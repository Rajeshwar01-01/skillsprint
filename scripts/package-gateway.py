"""Build one HTTPS HTTP API stack using the retained SkillSprint data stores."""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
release = root / 'release'
release.mkdir(exist_ok=True)
parser = argparse.ArgumentParser()
for option in ['table', 'secret-arn', 'video-bucket', 'artifact-bucket']:
    parser.add_argument('--' + option, required=True)
args = parser.parse_args()
if not args.table.startswith('skillsprint-prod-DataTable-') or not args.video_bucket.startswith('skillsprint-prod-videobucket-') or ':secret:GithubSecret-' not in args.secret_arn:
    parser.error('Use only the resources retained from the SkillSprint production stack.')
types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
         '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml'}
dist = root / 'dist'
files = [dist / 'index.html', dist / 'icon.svg', *sorted((dist / 'assets').glob('*'))]
manifest = {p.relative_to(dist).as_posix(): types[p.suffix] for p in files}
bundle = release / 'gateway.zip'
with ZipFile(bundle, 'w', ZIP_DEFLATED) as archive:
    archive.write(root / '.build' / 'index.cjs', 'index.cjs')
    archive.writestr('manifest.json', json.dumps(manifest))
    for file in manifest:
        archive.write(dist / file, 'public/' + file)
key = 'gateway-' + hashlib.sha256(bundle.read_bytes()).hexdigest()[:12] + '.zip'
bundle = bundle.replace(release / key)

template = json.loads((root / 'infra' / 'template.json').read_text())
template['Description'] = 'SkillSprint: production website and API on HTTPS via API Gateway and Lambda. Uses existing private student data stores.'
resources = template['Resources']
for name in ['WebsiteBucket', 'VideoBucket', 'DataTable', 'GithubSecret', 'Distribution', 'WebsitePolicy',
             'OriginAccess', 'ApiCache', 'ApiForwarding', 'SecurityHeaders']:
    del resources[name]
params = template['Parameters']
params['Environment']['Default'] = 'prod'
params['BackendObject']['Default'] = key
params['DeploymentBucket']['Default'] = args.artifact_bucket
for name, value in [('DataTable', args.table), ('GithubSecret', args.secret_arn), ('VideoBucket', args.video_bucket)]:
    params[name] = {'Type': 'String', 'Default': value, 'AllowedValues': [value]}
def sub(value):
    return {'Fn::Sub': value}

env = resources['ApiFunction']['Properties']['Environment']['Variables']
env.update(APP_ORIGIN=sub('${Api.ApiEndpoint}'), SERVE_FRONTEND='true')
resources['ApiRoute']['Properties']['RouteKey'] = '$default'
resources['ApiPermission']['Properties']['SourceArn'] = sub('arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*')
policy = resources['ApiRole']['Properties']['Policies'][0]['PolicyDocument']
for statement in policy['Statement']:
    action = statement['Action'][0]
    if action.startswith('dynamodb:'):
        statement['Resource'] = sub('arn:${AWS::Partition}:dynamodb:${AWS::Region}:${AWS::AccountId}:table/${DataTable}')
    if action.startswith('s3:'):
        statement['Resource'] = sub('arn:${AWS::Partition}:s3:::${VideoBucket}' + ('' if action == 's3:ListBucket' else '/users/*'))
outputs = template['Outputs']
del outputs['WebsiteBucket'], outputs['CloudFrontId']
outputs['WebsiteUrl']['Value'] = sub('${Api.ApiEndpoint}')
outputs['GitHubOAuthCallback']['Value'] = sub('${Api.ApiEndpoint}/api/auth/github/callback')
(release / 'gateway.json').write_text(json.dumps(template, indent=2) + '\n')
print('Ready for private upload:', key, 'and gateway.json')
