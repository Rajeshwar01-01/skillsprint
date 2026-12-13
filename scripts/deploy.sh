#!/usr/bin/env bash
set -euo pipefail
# Run from the extracted, locally built release in AWS CloudShell.
region="${1:-us-east-1}"
environment="${2:-dev}"
[[ "$region" =~ ^[a-z]{2}-[a-z]+-[0-9]+$ ]] || { echo 'Choose a standard AWS region.' >&2; exit 1; }
[[ "$environment" == 'dev' || "$environment" == 'prod' ]] || { echo 'Environment must be dev or prod.' >&2; exit 1; }
for file in backend.zip infra/template.json dist/index.html; do
  [[ -f "$file" ]] || { echo "Missing release file: $file" >&2; exit 1; }
done
account_id="$(aws sts get-caller-identity --query Account --output text)"
[[ "$account_id" =~ ^[0-9]{12}$ ]] || { echo 'Sign in to the intended AWS account first.' >&2; exit 1; }
stack="skillsprint-$environment"
existing_description="$(aws cloudformation describe-stacks --region "$region" --stack-name "$stack" --query 'Stacks[0].Description' --output text 2>/dev/null || true)"
if [[ -n "$existing_description" && "$existing_description" != SkillSprint:* ]]; then
  echo "A different stack already uses $stack. Choose another deployment name before continuing." >&2
  exit 1
fi
aws cloudformation validate-template --region "$region" --template-body file://infra/template.json >/dev/null
artifact_bucket="skillsprint-artifacts-$account_id-$region"
if ! aws s3api head-bucket --bucket "$artifact_bucket" --region "$region" 2>/dev/null; then
  if [[ "$region" == 'us-east-1' ]]; then
    aws s3api create-bucket --bucket "$artifact_bucket" --region "$region" >/dev/null
  else
    aws s3api create-bucket --bucket "$artifact_bucket" --region "$region" --create-bucket-configuration "LocationConstraint=$region" >/dev/null
  fi
fi
aws s3api put-public-access-block --bucket "$artifact_bucket" --region "$region" --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
object_key="releases/$(date -u +%Y%m%dT%H%M%SZ)-$RANDOM/backend.zip"
aws s3 cp backend.zip "s3://$artifact_bucket/$object_key" --region "$region" --only-show-errors
aws cloudformation deploy --region "$region" --stack-name "$stack" --template-file infra/template.json --capabilities CAPABILITY_IAM --parameter-overrides "Environment=$environment" "DeploymentBucket=$artifact_bucket" "BackendObject=$object_key" DailyAiVideoLimit=0 --tags Project=SkillSprint "Environment=$environment" --no-fail-on-empty-changeset
aws cloudformation describe-stacks --region "$region" --stack-name "$stack" --query 'Stacks[0].Outputs' --output json > stack-outputs.json
website_bucket="$(python3 -c 'import json; print(next(x["OutputValue"] for x in json.load(open("stack-outputs.json")) if x["OutputKey"] == "WebsiteBucket"))')"
distribution="$(python3 -c 'import json; print(next(x["OutputValue"] for x in json.load(open("stack-outputs.json")) if x["OutputKey"] == "CloudFrontId"))')"
aws s3 sync dist/ "s3://$website_bucket/" --region "$region" --exclude index.html --cache-control 'public,max-age=31536000,immutable' --only-show-errors
aws s3 cp dist/index.html "s3://$website_bucket/index.html" --region "$region" --content-type text/html --cache-control 'no-cache' --only-show-errors
aws cloudfront create-invalidation --distribution-id "$distribution" --paths / /index.html >/dev/null
echo 'SkillSprint deployment outputs:'
cat stack-outputs.json
echo 'Next: register the GitHub OAuth callback above, then set clientId and clientSecret in the indicated AWS secret.'
echo 'AI video generation remains disabled. Review model access and pricing before enabling a daily quota.'
