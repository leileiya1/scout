"""P0 experimental library: caller supplies an already authorized root directory FD.
No CLI, git subprocess, worktree read, home discovery, writes or networking.
"""
from contextlib import contextmanager, ExitStack
import hashlib
import os
import re
import stat
import zlib

OID = re.compile(rb'[0-9a-f]{40}')
SOURCE = re.compile(r'src/(?:[a-z][a-z0-9_]{0,23}/){0,3}[A-Za-z][A-Za-z0-9_]{0,47}\.(?:java|kt|go|py|ts|js|cs|rs|cpp|c)')
EXCLUDED = re.compile(r'(?:^|/)(?:dist|target|out|build|generated|vendor|node_modules|coverage|bin|obj|artifacts|secrets?|credentials?|certs?|keys?)(?:/|\.)', re.I)
NOFOLLOW = os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC | os.O_NONBLOCK
LIMIT = 65536

class Unavailable(Exception):
    pass

def check(ok):
    if not ok:
        raise Unavailable('SOURCE_UNAVAILABLE')

def identity(st):
    return st.st_dev, st.st_ino

@contextmanager
def child(parent, name, directory=False):
    # Every component is opened relative to an existing directory, never stat(path) then read(path).
    check(isinstance(name, bytes) and name not in (b'.', b'..') and re.fullmatch(rb'[a-zA-Z0-9_-]{1,64}|\.git', name))
    fd = os.open(name, NOFOLLOW | (os.O_DIRECTORY if directory else 0), dir_fd=parent)
    try:
        s = os.fstat(fd)
        check(s.st_dev == os.fstat(parent).st_dev and s.st_uid == os.geteuid() and s.st_mode & 0o022 == 0)
        check(stat.S_ISDIR(s.st_mode) if directory else stat.S_ISREG(s.st_mode) and s.st_nlink == 1)
        yield fd
    finally:
        os.close(fd)

def read(parent, name, cap):
    with child(parent, name) as fd:
        size = os.fstat(fd).st_size
        check(0 < size <= cap)
        data = os.read(fd, cap + 1)
        check(len(data) == size and not os.read(fd, 1))
        return data

def head(git):
    value = read(git, b'HEAD', 128)
    if value == b'ref: refs/heads/main\n':
        with child(git, b'refs', True) as refs, child(refs, b'heads', True) as heads:
            value = read(heads, b'main', 41)
    check(len(value) == 41 and value.endswith(b'\n') and OID.fullmatch(value[:-1]))
    return value[:-1]

def object_bytes(objects, oid, kind):
    check(OID.fullmatch(oid) and kind in (b'commit', b'tree'))
    with child(objects, oid[:2], True) as sub:
        compressed = read(sub, oid[2:], LIMIT)
    dec = zlib.decompressobj()
    raw = dec.decompress(compressed, LIMIT + 1)
    check(len(raw) <= LIMIT and dec.eof and not dec.unused_data and not dec.unconsumed_tail)
    prefix, sep, body = raw.partition(b'\0')
    check(sep and prefix == kind + b' ' + str(len(body)).encode() and hashlib.sha1(raw).hexdigest().encode() == oid)
    return body

def lookup(tree, name, directory):
    pos = 0
    found = None
    while pos < len(tree):
        end = tree.find(b'\0', pos)
        check(end > pos and end + 21 <= len(tree))
        mode, space, entry = tree[pos:end].partition(b' ')
        check(space and entry and b'/' not in entry)
        if entry == name:
            check(found is None and (mode == b'40000' if directory else mode in (b'100644', b'100755')))
            found = tree[end+1:end+21].hex().encode()
        pos = end + 21
    check(found is not None)
    return found

def resolve(root_fd, root_identity, commit, relative_file):
    """Only the trusted supervisor can bind FD+identity. Never return raw bytes or exceptions."""
    try:
        st = os.fstat(root_fd)
        check(stat.S_ISDIR(st.st_mode) and st.st_uid == os.geteuid() and st.st_mode & 0o022 == 0
              and identity(st) == root_identity)
        wanted = commit.encode('ascii')
        check(OID.fullmatch(wanted) and len(relative_file) <= 132 and SOURCE.fullmatch(relative_file)
              and not EXCLUDED.search(relative_file))
        parts = relative_file.encode('ascii').split(b'/')
        with ExitStack() as stack:
            git = stack.enter_context(child(root_fd, b'.git', True))
            before = head(git)
            if before != wanted:
                return {'head': before.decode(), 'blob': None}  # no object access
            objects = stack.enter_context(child(git, b'objects', True))
            body = object_bytes(objects, wanted, b'commit')
            first = body.split(b'\n', 1)[0]
            check(first.startswith(b'tree ') and OID.fullmatch(first[5:]))
            oid = first[5:]
            for i, component in enumerate(parts):
                oid = lookup(object_bytes(objects, oid, b'tree'), component, i + 1 < len(parts))
            # The tree names the committed blob. Never read/open the blob or any working-tree path.
            check(head(git) == before)
            check(identity(os.stat(b'.git', dir_fd=root_fd, follow_symlinks=False)) == identity(os.fstat(git)))
            return {'head': before.decode(), 'blob': oid.decode()}
    except (OSError, ValueError, AttributeError, TypeError, zlib.error, Unavailable):
        pass
    raise Unavailable('SOURCE_UNAVAILABLE')
