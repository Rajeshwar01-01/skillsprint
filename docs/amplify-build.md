# Building SkillSprint for AWS Amplify

The original application uses API Gateway and Lambda for a verified student workspace. The AWS Amplify skill informed the separate, public React and Vite frontend, build settings and verification plan. A reviewer can complete the learning loop without an account. This file records the build work independently of any competition submission or hosting status.

## Tooling record

The project uses the [AWS Agent Toolkit's Amplify skill, version 3](https://github.com/aws/agent-toolkit-for-aws/tree/44524aae301a4b49ca9d1697ded693f9977d5a31/skills/core-skills/aws-amplify). I installed the skill and its references from the official source in the project's local Codex skills directory. The toolkit checkout and installed files are excluded from the application bundle.

To reproduce the source installation in PowerShell, start at the project root with an empty destination for the skill.

```powershell
git clone --filter=blob:none --sparse https://github.com/aws/agent-toolkit-for-aws.git ../aws-agent-toolkit
git -C ../aws-agent-toolkit sparse-checkout set skills/core-skills/aws-amplify
git -C ../aws-agent-toolkit checkout 44524aae301a4b49ca9d1697ded693f9977d5a31
New-Item -ItemType Directory -Force .agents/skills
Copy-Item ../aws-agent-toolkit/skills/core-skills/aws-amplify .agents/skills/aws-amplify -Recurse
Get-FileHash .agents/skills/aws-amplify/SKILL.md -Algorithm SHA256
```

The installed Windows copy of SKILL.md has SHA-256 `A8363F570D7A59E9E2D8A22CD27ABEFBBC981F142ED408AC5B3BEA0F7DF06663`. Git line-ending conversion can change the file hash. The pinned commit is the source of record.

## Decisions from the skill

- With no existing Amplify backend or generation-specific configuration, use Amplify Gen 3 for this frontend. Select the Basic plan and check existing apps before creating a new one.
- Build with Node.js 24, pnpm 11, `pnpm install --frozen-lockfile` and `pnpm run build:amplify`. Set the output directory to `dist-public`. The Vite mode includes a local practice adapter. It needs no backend role, API keys, database or OAuth callback. Never publish a repository root, secrets directory or release bundle as static content.
- Keep the account deployment on its existing origin. Its regular Vite build excludes the practice module. A practice balance is editable by the browser owner and is never trusted by the account service.
- Verify the URL returned by Amplify in a fresh browser session. Check that the dashboard, both questions, a three-scene creation and an export work without a redirect or password. Repeat a question and refresh to check persistence. Review the separate account link and test a narrow viewport before sharing the link.

## Local verification and cost

Node.js 24.22.3, pnpm 11.25.0 and Vite 8.4.2. TypeScript and both Vite builds passed. All 15 automated tests passed, including three tests for browser practice.

Estimated public frontend cost is USD 0 per month within [Amplify Basic allowances](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html). Limits are shared across the account. The separate account workspace may incur charges for API Gateway, Lambda, DynamoDB, S3, Secrets Manager, logs and data transfer. Optional paid AI generation is disabled in practice mode. These are planning assumptions, not a reading from a billing statement.

[Amplify agent setup](https://docs.aws.amazon.com/amplify/latest/userguide/deploy-with-ai-agents.html) · [Deployment guide](https://docs.aws.amazon.com/amplify/latest/userguide/deploy-your-app-app.html)
