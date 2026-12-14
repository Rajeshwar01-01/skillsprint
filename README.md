# SkillSprint

A student learning workspace with GitHub account verification, daily web-development lessons, progress and usage statistics, four themes, assignment deadlines, a personal reading list, a project portfolio, and an animated explainer studio.

## Public study mode for AWS Amplify

**Daily Life Enhancement** · #daily-life-enhancement

[Watch the 93-second walkthrough](https://youtu.be/jW3a_ILzd3U) · [English captions](docs/SkillSprint-English.srt) · [Read the DynamoDB build story](https://builder.aws.com/content/3NRifa3aldFUXY0SHGeLAHfQN8A/how-skillsprint-uses-dynamodb-to-award-quiz-credits-only-once)

Use **Start lesson**, read the example and check your answer. Complete two different lessons, then choose **Turn this lesson into a video**. Edit the three captions, create the animation and export it locally. Repeating a quiz does not earn more credits. Credits have no monetary value.

This version requires no login. Practice progress, tasks, reading and creations stay in this browser. Avoid personal information on a shared computer. Use Settings to clear the workspace. No practice credit or sample data is transferred to the account service.

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm run build:amplify
pnpm exec vite preview --outDir dist-public
```

Publish only `dist-public/` for the public frontend. See [how the Amplify skill was used, build checks and cost boundaries](docs/amplify-build.md).

## Separate verified workspace

[Open the account service](https://24zg3ntxge.execute-api.us-east-1.amazonaws.com/) and choose **Continue with GitHub**. Complete two lessons to earn four credits. Spend three in Creation studio to make a 12-second Canvas animation.

The production stack `skillsprint-web-prod` in `us-east-1` serves the React and Vite frontend and Node.js API together over HTTPS through API Gateway and Lambda. The app uses DynamoDB, Secrets Manager, private S3 buckets, and an app-specific execution role. This account service has its own deployment and session cookies.

## Open and run in VS Code

Use Node.js 24 and pnpm 11 or newer.

```sh
pnpm install
pnpm dev
```

Open http://127.0.0.1:5173. VS Code tasks are included for starting, building, and testing. The **Explore a sample workspace** option is available only in local development. It is disabled in the production Lambda entry point, regardless of a demo environment flag.

Local preview data is saved in `.local/preview-state.json`, which is excluded from Git. Real GitHub sign-in is available locally once a GitHub OAuth app is configured in a private `.env` file. A sample preview account is not a verified identity.

## Verification and account data

The OAuth authorization-code flow uses state and PKCE, checks identity with GitHub on every sign-in, and requires an email address GitHub reports as verified. Only `read:user` and `user:email` scopes are requested. This verifies the student's GitHub account and email. It does not establish college enrollment.

GitHub access tokens are used for the identity lookup, then discarded. They are not sent to the frontend or stored in the database. Session cookies are HTTP-only, secure in production, and expire after seven days. Session keys are hashed in DynamoDB. Mutating requests require a matching Origin and session CSRF token. Account data is selected using the authenticated GitHub numeric user ID.

Account deletion removes the active profile, progress, projects, canvas storyboards, and generated AI video objects. All old sessions become invalid, including if the account is created again later. DynamoDB point-in-time recovery can retain backup history for its configured recovery window. Operational logs retain error type and request path, not provider tokens or submitted account content.

## Study desk

Save up to 100 assignments or personal tasks with optional due dates, filter completed work, and track up to 50 books, articles, or class-note links. Reading items can be marked Want to read, Currently reading, or Finished. These lists are private to the signed-in student and stored with their profile in DynamoDB. Reading links must use HTTPS. Removing an item requires a second confirmation in the interface. Existing profiles gain these fields when they first save an item. Tasks and reading progress do not award XP or spend creation credits.

## Learning and creation credits

The starter learning path contains six original lessons with MDN links. A correctly completed lesson grants 30 XP and two creation credits once. Repeated submissions can be used for practice without earning additional credits. Focus minutes are measured on the server. Portfolio links are student submissions, not automatically assessed certificates.

Credits are in-app learning rewards. A saved canvas creation costs three credits; an AI video job costs eight. Saving a canvas creation makes three animated caption scenes that can be previewed and exported as a silent twelve-second 720p video in a compatible browser. MediaRecorder chooses a supported WebM or MP4 container. Re-exporting an existing canvas creation does not spend more credits.

AI video uses Amazon Bedrock's asynchronous video API. The adapter targets `amazon.nova-reel-v1:1`, with six-second 720p output. This model's documented region is `us-east-1`. Actual availability, pricing, and access must be verified in the owner's AWS account before activation. Model ID is configurable. The default daily AI quota is **zero**, so paid generation is off until explicitly enabled. Quota checks apply across the entire workspace. Failed or quota-blocked jobs return the student's credits once. Generated media is private and download links expire after five minutes. Stored AI media expires after thirty days; the creation record remains in the account.

Canvas generation is a motion-graphics renderer, not an AI video model. The AI option is separately identified and unavailable until the owner connects/enables it.

## Configure GitHub sign-in

For local development, create a GitHub OAuth app with:

- Homepage: `http://127.0.0.1:5173`
- Callback: `http://127.0.0.1:5173/api/auth/github/callback`

Copy `.env.example` to `.env`, then set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. Keep this file private. Use a separate OAuth app for production so the callback stays exact for each environment.

The production GitHub OAuth app is already configured. If you move the site, update its homepage and exact redirect URI from the new CloudFormation outputs `WebsiteUrl` and `GitHubOAuthCallback`. Keep wildcard matching off. The secret at `GithubSecretArn` uses the following format.

```json
{"clientId":"your-client-id","clientSecret":"your-client-secret"}
```

No real credential belongs in source control, frontend configuration, chat logs, or CloudFormation outputs. The owner account is identified using `AdminGithubId`; the default matches Rajeshwar01-01's numeric GitHub account ID.

## Build, test, and package

```sh
pnpm typecheck
pnpm test
pnpm build
```

The tests cover OAuth state/PKCE and replay handling, unverified-email rejection, production demo rejection, CSRF and origin enforcement, student data isolation, duplicate-reward prevention, creation idempotency, AI quotas and refunds, server-measured focus time, and invalidation of old sessions after account deletion.

## Update the live AWS deployment

The initial stack `skillsprint-prod` rolled back because CloudFront required AWS account verification. It retained a table, a GitHub credential store, a video bucket, and an empty website bucket. The active stack `skillsprint-web-prod` uses the first three resources as parameters. Keep them intact. It serves the site directly from the Lambda bundle. API Gateway and Lambda usage applies to asset requests too. Storage and normal AWS usage can incur charges.

1. Run the checks and build above. In CloudFormation, open **Parameters** for `skillsprint-web-prod`. Use the existing values of `DataTable`, `GithubSecret` (ARN only), `VideoBucket`, and `DeploymentBucket` to build the release.

```sh
python scripts/package-gateway.py --table "<DataTable>" --secret-arn "<GithubSecret>" --video-bucket "<VideoBucket>" --artifact-bucket "<DeploymentBucket>"
```

2. Upload the generated `release/gateway-<hash>.zip` and `release/gateway.json` to the root of the same private deployment bucket. Keep the previous ZIP for rollback.
3. Update **skillsprint-web-prod** with the new template from S3. Explicitly change `BackendObject` to the new ZIP filename. Keep the existing resource parameters, owner ID and `DailyAiVideoLimit=0`. Review the change set before submitting. Stop if any data resources would be deleted or replaced.
4. Check the website and `/api/health`, then test sign-in, a page reload, and saved preferences. To roll back an application-only change, restore the previous `BackendObject` value.

## Optional separate CloudFront deployment

`python scripts/package-release.py` packages a separate CloudFront and S3 architecture from `infra/template.json`. Use that package and `deploy.sh` only for a new environment with CloudFront access. They create additional infrastructure and cannot update the live API Gateway stack. Configure a separate OAuth app for any additional environment.

References: [GitHub OAuth web flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps), [Amazon Nova video access](https://docs.aws.amazon.com/nova/latest/userguide/video-gen-access.html), [Nova Reel availability](https://docs.aws.amazon.com/nova/latest/userguide/video-generation.html).

## License

Copyright 2026 Rajeshwar Tiwari. Original SkillSprint code is available under the [Apache License, Version 2.0](LICENSE). Dependencies retain their own licenses.
