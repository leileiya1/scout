"""Build a clean local native Mod. Destination must not exist. No installs, symlinks or project discovery."""
from pathlib import Path
import shutil,sys
root=Path(__file__).resolve().parents[1];dest=Path(sys.argv[1])
product=['.claude-plugin/plugin.json','hooks/hooks.json','hooks/register.ts','README.md','tests/pane.test.ts']
core=['m6/workflow','m6/policy','m6/display','m1/registry','m1/validation']
dest.mkdir(mode=0o700)
for source,target in [(root/'mods/m6'/x,dest/x) for x in product]+[(root/'core'/(x+'.ts'),dest/'core'/(x+'.ts')) for x in core]:
    target.parent.mkdir(exist_ok=True,parents=True)
    shutil.copyfile(source,target)
shutil.copyfile(root/'LICENSE',dest/'LICENSE')
