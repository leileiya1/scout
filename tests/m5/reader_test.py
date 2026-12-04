"""POSIX file and deterministic interleaving checks on synthetic objects only."""
from pathlib import Path
from unittest.mock import patch
import contextlib, os, sys, tempfile, unittest, zlib
HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE),str(HERE.parents[1]/'local/m5')]
from fixture import provision
import git_metadata as m

class Reader(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.lab=Path(tmp.name)
        self.row=provision(self.lab)[0]
        self.root=self.lab/'one'
        self.g=self.root/'.git'
        self.fd=os.open(self.root,m.NOFOLLOW|os.O_DIRECTORY)
        self.addCleanup(os.close,self.fd)
        self.identity=m.identity(os.fstat(self.fd))
    def get(self,file='src/Calc.py',identity=None):
        return m.resolve(self.fd,identity or self.identity,self.row['commit'],file)
    def test_relative_root_identity_and_root_replacement(self):
        with self.assertRaises(m.Unavailable): self.get(identity=(0,0))
        self.root.rename(self.lab/'old')
        self.root.symlink_to(self.lab/'two',target_is_directory=True)
        self.assertEqual(self.get()['blob'],self.row['sites'][0]['blob']) # original pinned root, not sibling
    def test_worktree_and_blob_never_opened(self):
        src=self.root/'src/Calc.py'
        src.unlink(); src.symlink_to(self.root/'.env')
        blob=self.row['sites'][0]['blob']
        obj=self.g/'objects'/blob[:2]/blob[2:]
        obj.unlink()  # tree locator does not assert blob availability
        allow={b'.git',b'HEAD',b'refs',b'heads',b'main',b'objects'}
        opened=[]
        orig=os.open
        def observe(name,flags,*a,**kw):
            self.assertIn('dir_fd',kw)
            self.assertTrue(name in allow or m.re.fullmatch(rb'[0-9a-f]{2}|[0-9a-f]{38}',name))
            self.assertNotEqual(name,blob[2:].encode())
            opened.append(name)
            return orig(name,flags,*a,**kw)
        with patch.object(os,'open',observe): self.assertEqual(self.get()['blob'],blob)
        self.assertTrue(opened and len(opened)<=20)
    def test_committed_symlink_is_not_source(self):
        with self.assertRaises(m.Unavailable): self.get('src/Jump.py')
    def test_exclusions_before_open(self):
        with patch.object(os,'open',side_effect=AssertionError('unexpected open')):
            for bad in ['../src/x.py','src/.env','src/secret.pem','src/dist/x.js','src/secrets/x.py','src/Key.ts','/x.py']:
                with self.subTest(bad=bad), self.assertRaises(m.Unavailable): self.get(bad)
    def test_detached_and_unsupported_ref(self):
        h=self.g/'HEAD'
        h.write_text(self.row['commit']+'\n')
        self.assertEqual(self.get()['head'],self.row['commit'])
        for invalid in ['ref: refs/heads/else\n','ref: ../../outside\n','ref: refs/heads/main\x00\n','x'*140]:
            h.write_text(invalid)
            with self.assertRaises(m.Unavailable): self.get()
    def test_packed_or_missing_ref_is_unsupported(self):
        (self.g/'refs/heads/main').unlink()
        (self.g/'packed-refs').write_text(self.row['commit']+' refs/heads/main\n')
        with self.assertRaises(m.Unavailable): self.get()
    def test_no_traversal_of_metadata_symlinks(self):
        for rel in ['refs','refs/heads','HEAD','objects','.']:
            src=self.g/rel if rel!='.' else self.g
            other=self.lab/'two'/'.git'/rel
            tmp=src.parent/'away'
            src.rename(tmp); src.symlink_to(other)
            try:
                with self.assertRaises(m.Unavailable): self.get()
            finally: src.unlink();tmp.rename(src)
    def test_wrong_mode_hardlink_fifo(self):
        h=self.g/'HEAD';h.chmod(0o666)
        with self.assertRaises(m.Unavailable): self.get()
        h.chmod(0o644);os.link(h,self.lab/'alias')
        with self.assertRaises(m.Unavailable): self.get()
        h.unlink();os.mkfifo(h)
        with self.assertRaises(m.Unavailable): self.get()
    def test_object_size_type_and_hash(self):
        oid=self.row['commit'];obj=self.g/'objects'/oid[:2]/oid[2:]
        obj.chmod(0o600)
        for data in [b'x'*65537,b'bad',zlib.compress(b'x'*65537),zlib.compress(b'blob 2\0ok'),
                     zlib.compress(b'commit 2\0ok'),zlib.compress(b'commit 2\0ok')+b'z']:
            obj.write_bytes(data)
            with self.assertRaises(m.Unavailable): self.get()
    def test_tree_requires_one_ordinary_entry(self):
        one=b'100644 Calc.py\0'+bytes(20)
        for bad in [one+one,one[:-1],b'160000 Calc.py\0'+bytes(20),b'120000 Calc.py\0'+bytes(20)]:
            with self.assertRaises(m.Unavailable): m.lookup(bad,b'Calc.py',False)
    def test_head_changed_while_resolving(self):
        original=m.head;calls=[]
        def changing(fd):
            if calls: (self.g/'refs/heads/main').write_text('a'*40+'\n')
            calls.append(1)
            return original(fd)
        with patch.object(m,'head',changing),self.assertRaises(m.Unavailable): self.get()
        self.assertEqual(len(calls),2)
    def test_swap_to_symlink_at_open(self):
        orig=m.child
        @contextlib.contextmanager
        def swap(fd,name,directory=False):
            if name==b'objects':
                (self.g/'objects').rename(self.g/'old')
                (self.g/'objects').symlink_to(self.lab/'two/.git/objects')
            with orig(fd,name,directory) as opened: yield opened
        with patch.object(m,'child',swap), self.assertRaises(m.Unavailable): self.get()
    def test_git_directory_exchanged_after_open(self):
        orig=m.object_bytes
        def swap(*args):
            if not (self.root/'old').exists():
                self.g.rename(self.root/'old')
                self.g.symlink_to(self.lab/'two/.git')
            return orig(*args)
        with patch.object(m,'object_bytes',swap), self.assertRaises(m.Unavailable): self.get()
if __name__=='__main__': unittest.main(verbosity=2)
