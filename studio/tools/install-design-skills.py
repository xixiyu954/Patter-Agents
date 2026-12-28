"""Install the project's pinned design/review skills. Existing skills are never overwritten."""
import argparse
import hashlib
import json
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import shutil

PINS = [
  [
    "dickwu/apple-design-skill",
    "c17a42f60d70082b21fc3f169d70f5ad637fa1f7",
    "plugin/skills/apple-design",
    "apple-design",
    "apple"
  ],
  [
    "emilkowalski/skills",
    "82d613b20ae1ef6e8c1951232d8f8edabf784f95",
    "skills/animation-performance",
    "animation-performance",
    "emil"
  ],
  [
    "emilkowalski/skills",
    "82d613b20ae1ef6e8c1951232d8f8edabf784f95",
    "skills/interrupt-ui",
    "interrupt-ui",
    "emil"
  ],
  [
    "emilkowalski/skills",
    "82d613b20ae1ef6e8c1951232d8f8edabf784f95",
    "skills/fix-layout-shift",
    "fix-layout-shift",
    "emil"
  ],
  [
    "vercel-labs/agent-skills",
    "18e8440f8e9eebe072fe1617bf19af957e942a97",
    "skills/react-best-practices",
    "vercel-react-best-practices",
    "agent-skills"
  ],
  [
    "vercel-labs/agent-skills",
    "18e8440f8e9eebe072fe1617bf19af957e942a97",
    "skills/web-design-guidelines",
    "web-design-guidelines",
    "agent-skills"
  ],
  [
    "vercel/components.build",
    "0861fbcfe4f78c50eaafc202f5fb7661d641ddff",
    "skills/building-components",
    "building-components",
    "components.build"
  ],
  [
    "pbakaus/impeccable",
    "3c761b60f7ef4c27c8254692b7138b63ff9a90df",
    ".claude/skills/impeccable",
    "impeccable",
    "impeccable"
  ],
  [
    "awesome-skills/code-review-skill",
    "4850184dfd7765ea7b3c5c4e9b6cf8e0815ee7cb",
    ".",
    "code-review-skill",
    "code-review"
  ],
  [
    "anthropics/skills",
    "719bc4d770751e89b8937629f83a2f87bcdef070",
    "skills/frontend-design",
    "frontend-design",
    "skills"
  ],
  [
    "mblode/agent-skills",
    "62166b669cc8e4accd4ae9faf8b23e00197fc7e3",
    "skills/ui-animation",
    "ui-animation",
    "mblode"
  ]
]

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", type=Path, help="Optional verified Git checkouts, one folder per alias")
    parser.add_argument("--installer", type=Path, default=Path.home()/".codex/skills/.system/skill-installer/scripts/install-skill-from-github.py")
    parser.add_argument("--codex",action="store_true",help="Also install for the current Codex user")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[2]
    sys.path.insert(0, str(args.installer.parent))
    setup = runpy.run_path(str(args.installer))
    with tempfile.TemporaryDirectory() as tmp:
        for repo, pin, folder, name, alias in PINS:
            stage = Path(tmp)/name
            if args.cache:
                src = args.cache/alias
                def git(*params):
                    return subprocess.check_output(["git", "-C", str(src), *params]).decode().strip()
                if git("rev-parse", "HEAD") != pin or git("status","--porcelain","--",folder):
                    raise ValueError(f"{alias} different revision or changed files")
                for item in git("-c","core.quotepath=false","ls-tree","-r","--name-only",pin,folder).splitlines():
                    dest = stage/(src/item).relative_to(src/folder)
                    if folder=="." and dest.relative_to(stage).parts[0] not in ("SKILL.md","reference","scripts","assets","LICENSE"):
                        continue
                    if (src/item).is_symlink():
                        raise ValueError(f"Unexpected symlink in {name}")
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(src/item, dest)
            else:
                subprocess.run([sys.executable,str(args.installer),"--repo",repo,"--ref",pin,"--path",folder,"--name",name,"--dest",tmp,"--method","download"],check=True)
            setup["_validate_skill_name"](name)
            setup["_validate_skill"](str(stage),tmp)
            if f"name: {name}" not in (stage/"SKILL.md").read_text(encoding="utf-8").splitlines()[:8]:
                raise ValueError(f"Invalid name in {name}")
            hosts=[root/".agents/skills",root/".claude/skills"]
            if args.codex:
                hosts.append(Path(setup["_default_dest"]()))
            for base in hosts:
                dst = base/name
                if not dst.exists():
                    setup["_copy_skill"](str(stage),str(dst))
                setup["_validate_skill"](str(dst),str(base))
                for md in (p for p in stage.rglob("*") if p.is_file()):
                    if digest(md)!=digest(dst/md.relative_to(stage)):
                        raise ValueError(f"Review existing {dst} before changing its contents")
            print(json.dumps(dict(name=name, repo=repo, commit=pin, sha256=digest(stage/"SKILL.md"), verified=[str(h) for h in hosts])))
if __name__=="__main__":
    main()
