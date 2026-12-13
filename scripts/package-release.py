from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import json
import shutil

root = Path(__file__).resolve().parents[1]
release = root / 'release'
release.mkdir(exist_ok=True)
backend = root / '.build' / 'index.cjs'
if not backend.is_file() or not (root / 'dist' / 'index.html').is_file():
    raise SystemExit('Run pnpm build before packaging.')
with ZipFile(release / 'backend.zip', 'w', ZIP_DEFLATED) as archive:
    archive.write(backend, 'index.cjs')
with ZipFile(release / 'skillsprint-aws-release.zip', 'w', ZIP_DEFLATED) as archive:
    for path in (root / 'dist').rglob('*'):
        if path.is_file():
            archive.write(path, path.relative_to(root).as_posix())
    archive.write(release / 'backend.zip', 'backend.zip')
    archive.write(root / 'infra' / 'template.json', 'infra/template.json')
    archive.write(root / 'scripts' / 'deploy.sh', 'deploy.sh')
    archive.writestr('release-info.json', json.dumps({'app': 'SkillSprint', 'productionDemoEnabled': False, 'paidAiVideoDefault': 'disabled', 'requires': ['AWS sign-in', 'GitHub OAuth app registration', 'GitHub credentials in AWS Secrets Manager']}, indent=2))
print('AWS release:', release / 'skillsprint-aws-release.zip')
