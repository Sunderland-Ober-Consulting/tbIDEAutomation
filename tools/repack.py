# tools/repack.py: the library's package, tbIDEAutomation-<version>.twinpack, packed from a commit's blobs alone, as the
# twinBASIC compiler writes it when it builds src/tbIDEAutomation; what a GitHub release carries
# (.github/workflows/release.yml, on a tag push). Python 3.8 or later, git, and nothing else.
#
#   python tools/repack.py stage [--commit <c>] --out <dir>
#   python tools/repack.py pack [--commit <c>] (--out <file.twinpack> | --out-dir <dir>) [--expect <file.twinpack>]
#   python tools/repack.py notes [--tag <t>]
#   python tools/repack.py rehearse [--commit <c>] --work <dir> [--expect <file.twinpack>]
#
# stage   src/tbIDEAutomation at <c> (default HEAD), its blobs as git stores them, written under <dir>: what
#         jobs/release-check.job.json has the compiler build, so that the build is of the commit, not of the working tree.
# pack    The package at <c>, from blobs only, so neither line endings on disk nor core.autocrlf matter. The container
#         is the one impexp reads and writes, laid out as the compiler lays out a package it builds:
#           the root       named Settings' project.name; the standard folders a tree lacks added, empty
#           the order      each folder's entries in the reverse of impexp's order (folders, then files, each by name in
#                          UTF-16 code units)
#           an entry       revision 4 for a file, 0 for a folder; no flags; the category impexp gives the name
#           Settings       the blob as it is (the compiler writes Settings again only when the build changed a
#                          setting, as tblaunch build does without --register)
#           other files    text (no NUL byte, valid UTF-8) with every LF not after a CR made CR LF; the rest as it is
#         The library's version (IaLibrary.twin's IaLibraryVersion) must equal Settings' versionMajor.versionMinor.
#         versionRevision. --out-dir names the file tbIDEAutomation-<version>.twinpack. Prints the file and its sha1.
#         --expect: exit 1 unless the file equals that one, and then names the entries that differ;
#         jobs/release-check.job.json gives it the compiler's package of the staged commit.
# notes   The release's text: the tag's own message (the tag must be annotated), the commit, the protocol version
#         (IaWire.twin's ProtocolMajor and ProtocolMinor) and the library's version, which must be the tag's name.
#         Without --tag: the release's text for the version at HEAD, as a tag of it would give it.
# rehearse  The workflow's pack from the commit alone: a repository of <c> only, fetched at depth 1 under <dir>, and
#         its own tools/repack.py. The commit must be committed.
#
# Exit 0 done, 1 failed or not equal, 2 a mistake in the command line or an input that is not there.
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PACKAGE = "src/tbIDEAutomation"

# the container (the documentation repository's scripts/impexp.py describes it)
MAGIC = 0xEA0BA51C
FORMAT_VERSION = 1
CATEGORY_BY_NAME = {
    "Resources": 0x02,
    "Sources": 0x03,
    "Settings": 0x04,
    "ImportedTypeLibraries": 0x05,
    "Miscellaneous": 0x06,
    "Packages": 0x07,
}
STANDARD_FOLDERS = ["ImportedTypeLibraries", "Miscellaneous", "Packages", "Resources", "Sources"]
FILE_REVISION = 4


class Refused(Exception):
    def __init__(self, why, code=1):
        super().__init__(why)
        self.code = code


def git(cwd, *args, binary=False, check=True):
    p = subprocess.run(["git", *args], cwd=cwd, capture_output=True)
    if check and p.returncode != 0:
        raise Refused(f"git {' '.join(args)} in {cwd}: {p.stderr.decode(errors='replace').strip()}")
    if not check:
        return p.returncode == 0
    return p.stdout if binary else p.stdout.decode().strip()


def commit_of(rev):
    if not git(ROOT, "rev-parse", "--verify", "-q", f"{rev}^{{commit}}", check=False):
        raise Refused(f"no such commit: {rev}", 2)
    return git(ROOT, "rev-parse", f"{rev}^{{commit}}")


def blob(commit, path):
    return git(ROOT, "cat-file", "blob", f"{commit}:{path}", binary=True)


def sha1(data):
    return hashlib.sha1(data).hexdigest()


def write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)


def crlf(data):
    # a file with no NUL byte that is valid UTF-8 is text, and in it every LF not after a CR becomes CR LF
    if b"\0" in data:
        return data
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        return data
    return re.sub(rb"(?<!\r)\n", b"\r\n", data)


def by_code_unit(s):
    # impexp's order: by UTF-16 code unit
    return s.encode("utf-16-be")


# ---- the version ----------------------------------------------------------------------------------------------------

def versions_at(commit):
    lib = blob(commit, f"{PACKAGE}/Sources/IaLibrary.twin").decode("utf-8-sig")
    m = re.search(r'IaLibraryVersion As String = "([^"]+)"', lib)
    if not m:
        raise Refused("IaLibrary.twin has no IaLibraryVersion")
    version = m.group(1)
    s = json.loads(blob(commit, f"{PACKAGE}/Settings").decode("utf-8-sig"))
    in_settings = f"{s.get('project.versionMajor')}.{s.get('project.versionMinor')}.{s.get('project.versionRevision')}"
    if in_settings != version:
        raise Refused(f"IaLibraryVersion is {version}, and Settings say {in_settings}: put them in step")
    wire = blob(commit, f"{PACKAGE}/Sources/IaWire.twin").decode("utf-8-sig")
    parts = []
    for name in ("ProtocolMajor", "ProtocolMinor"):
        m = re.search(rf"Property Get {name}\(\) As Long\s+Return (\d+)", wire)
        if not m:
            raise Refused(f"IaWire.twin has no {name}")
        parts.append(m.group(1))
    return version, ".".join(parts)


# ---- the container --------------------------------------------------------------------------------------------------

def serialize(root):
    chunks = [struct.pack("<I", MAGIC)]

    def text(s):
        b = s.encode("utf-8")
        chunks.append(struct.pack("<I", len(b)) + b)

    def entry(e, is_root=False):
        if e["kind"] == "file":
            chunks.append(struct.pack("<h", 1))
            text(e["name"])
            chunks.append(struct.pack("<QIB", e["revision"], 0, e["category"]))
            chunks.append(struct.pack("<I", len(e["content"])) + e["content"])
            chunks.append(struct.pack("<I", 0))
        else:
            chunks.append(struct.pack("<h", FORMAT_VERSION if is_root else 2))
            text(e["name"])
            chunks.append(struct.pack("<QIBI", 0, 0, e["category"], len(e["children"])))
            for c in e["children"]:
                entry(c)

    entry(root, True)
    return b"".join(chunks)


def parse(data):
    # what serialize writes, back into entries, for naming the entries two packages differ in
    pos = [0]

    def take(fmt):
        v = struct.unpack_from(fmt, data, pos[0])
        pos[0] += struct.calcsize(fmt)
        return v

    def text():
        (n,) = take("<I")
        s = data[pos[0]:pos[0] + n].decode("utf-8", "replace")
        pos[0] += n
        return s

    if take("<I")[0] != MAGIC:
        raise Refused("not a twinBASIC project or package file")

    def entry(path, is_root=False):
        (kind,) = take("<h")
        name = text()
        revision, flags, category = take("<QIB")
        here = name if is_root else f"{path}/{name}"
        if kind == 1 and not is_root:
            (n,) = take("<I")
            content = data[pos[0]:pos[0] + n]
            pos[0] += n
            (k,) = take("<I")
            revisions = take(f"<{k}I") if k else ()
            return [(here, ("file", revision, flags, category, sha1(content), revisions))]
        (count,) = take("<I")
        out = [(here, ("folder", revision, flags, category, count))]
        for _ in range(count):
            out += entry(here)
        return out

    return entry("", True)


def tree_at(commit):
    # the package's entries at <commit>, as the compiler lays them out
    names = git(ROOT, "ls-tree", "-r", "--name-only", commit, PACKAGE).splitlines()
    if not names:
        raise Refused(f"{PACKAGE} has no files at {commit[:7]}")
    settings = json.loads(blob(commit, f"{PACKAGE}/Settings").decode("utf-8-sig"))
    root = {"kind": "folder", "name": settings.get("project.name") or os.path.basename(PACKAGE), "category": 0,
            "children": {}}
    for n in names:
        rel = n[len(PACKAGE) + 1:]
        data = blob(commit, n)
        data = data if rel == "Settings" else crlf(data)
        node = root
        parts = rel.split("/")
        for d in parts[:-1]:
            node = node["children"].setdefault(d, {"kind": "folder", "name": d, "category": CATEGORY_BY_NAME.get(d, 0),
                                                   "children": {}})
        node["children"][parts[-1]] = {"kind": "file", "name": parts[-1], "revision": FILE_REVISION,
                                       "category": CATEGORY_BY_NAME.get(parts[-1], 0), "content": data}
    for d in STANDARD_FOLDERS:
        if d.lower() not in {k.lower() for k in root["children"]}:
            root["children"][d] = {"kind": "folder", "name": d, "category": CATEGORY_BY_NAME[d], "children": {}}

    def ordered(node):
        if node["kind"] == "file":
            return node
        kids = node["children"].values()
        folders = sorted((k for k in kids if k["kind"] == "folder"), key=lambda k: by_code_unit(k["name"]))
        files = sorted((k for k in kids if k["kind"] == "file"), key=lambda k: by_code_unit(k["name"]))
        return {**node, "children": [ordered(k) for k in reversed(folders + files)]}

    return ordered(root), len(names)


# ---- the commands ---------------------------------------------------------------------------------------------------

def stage(commit, out):
    commit = commit_of(commit)
    out = os.path.abspath(out)
    if os.path.exists(out):
        shutil.rmtree(out)
    names = git(ROOT, "ls-tree", "-r", "--name-only", commit, PACKAGE).splitlines()
    for n in names:
        write(os.path.join(out, *n[len(PACKAGE) + 1:].split("/")), blob(commit, n))
    print(f"stage: {len(names)} file(s) of {PACKAGE} at {commit[:7]} in {out}")
    return 0


def pack(commit, out, out_dir, expect):
    commit = commit_of(commit)
    version, protocol = versions_at(commit)
    if out_dir:
        out = os.path.join(out_dir, f"tbIDEAutomation-{version}.twinpack")
    out = os.path.abspath(out)
    root, count = tree_at(commit)
    data = serialize(root)
    write(out, data)
    print(f"repack: tbIDEAutomation {version} (protocol {protocol}) at {commit[:7]}, {count} file(s)")
    print(f"repack: {out} {sha1(data)} {len(data)} bytes")
    if not expect:
        return 0
    if not os.path.isfile(expect):
        raise Refused(f"--expect names no file: {expect}", 2)
    with open(expect, "rb") as f:
        want = f.read()
    if want == data:
        print(f"repack: equal to {expect}")
        return 0
    a, b = dict(parse(data)), dict(parse(want))
    only_mine = [k for k in a if k not in b]
    only_theirs = [k for k in b if k not in a]
    differ = [k for k in a if k in b and a[k] != b[k]]
    order = [k for k, _ in parse(data)] != [k for k, _ in parse(want)]
    print(f"repack: NOT equal to {expect} ({sha1(want)}, {len(want)} bytes): only in the repack {only_mine[:20]}, "
          f"only in it {only_theirs[:20]}, differing {differ[:20]}"
          f"{', and the entries are in another order' if order else ''}")
    for k in differ[:5]:
        print(f"repack:   {k}: the repack {a[k]}, it {b[k]}")
    return 1


def notes(tag):
    if tag:
        if git(ROOT, "cat-file", "-t", f"refs/tags/{tag}", check=False) is False:
            raise Refused(f"no such tag: {tag}", 2)
        if git(ROOT, "cat-file", "-t", f"refs/tags/{tag}") != "tag":
            raise Refused(f"the tag {tag} is not annotated: fetch it as a tag object, or annotate it")
        commit = commit_of(f"refs/tags/{tag}")
        message = git(ROOT, "for-each-ref", f"refs/tags/{tag}", "--format=%(contents)")
        message = re.sub(r"\n-----BEGIN [A-Z ]*SIGNATURE-----.*", "", message, flags=re.S).strip()
    else:
        commit = commit_of("HEAD")
        message = None
    version, protocol = versions_at(commit)
    if tag and tag != version:
        raise Refused(f"the tag {tag} is on a commit whose library version is {version}")
    lines = [message or f"tbIDEAutomation {version}, protocol {protocol}", "",
             f"The library `tbIDEAutomation` {version}, which speaks protocol {protocol}, "
             f"as a twinBASIC package, packed from {commit}.",
             "The package's version is the repository's, not the protocol's (WIP.md, \"Versions and tags\")."]
    sys.stdout.write("\n".join(lines) + "\n")
    return 0


def rehearse(commit, work, expect):
    commit = commit_of(commit)
    work = os.path.abspath(work)
    shutil.rmtree(work, ignore_errors=True)
    clone = os.path.join(work, "repo")
    os.makedirs(clone)
    git(clone, "init", "-q")
    git(clone, "fetch", "-q", "--depth", "1", "file://" + ROOT.replace("\\", "/"), commit)
    git(clone, "-c", "advice.detachedHead=false", "checkout", "-q", commit)
    tool = os.path.join(clone, "tools", "repack.py")
    if not os.path.isfile(tool):
        raise Refused(f"the commit {commit[:7]} has no tools/repack.py")
    print(f"rehearse: {commit[:7]} fetched into {clone}, depth 1")
    args = [sys.executable, tool, "pack", "--out-dir", os.path.join(work, "dist")]
    if expect:
        args += ["--expect", os.path.abspath(expect)]
    p = subprocess.run(args, cwd=clone)
    if p.returncode != 0:
        return p.returncode
    n = subprocess.run([sys.executable, tool, "notes"], cwd=clone, capture_output=True, text=True)
    if n.returncode != 0:
        print(f"rehearse: notes failed: {n.stderr.strip()}")
        return 1
    print(f"rehearse: the release's notes begin: {n.stdout.splitlines()[0]}")
    return 0


def main(argv):
    def take(flag):
        if flag not in argv:
            return None
        i = argv.index(flag)
        if i + 1 >= len(argv):
            raise Refused(f"{flag} needs a value", 2)
        v = argv[i + 1]
        del argv[i:i + 2]
        return v

    if not argv or argv[0] in ("-h", "--help"):
        print(open(__file__, encoding="utf-8").read().split("\nimport ", 1)[0])
        return 0 if argv else 2
    cmd, argv = argv[0], argv[1:]
    if cmd == "stage":
        commit, out = take("--commit") or "HEAD", take("--out")
        if argv or not out:
            raise Refused("usage: repack.py stage [--commit <c>] --out <dir>", 2)
        return stage(commit, out)
    if cmd == "pack":
        commit = take("--commit") or "HEAD"
        out, out_dir, expect = take("--out"), take("--out-dir"), take("--expect")
        if argv or (out is None) == (out_dir is None):
            raise Refused("usage: repack.py pack [--commit <c>] (--out <file> | --out-dir <dir>) [--expect <file>]", 2)
        return pack(commit, out, out_dir, expect)
    if cmd == "notes":
        tag = take("--tag")
        if argv:
            raise Refused("usage: repack.py notes [--tag <t>]", 2)
        return notes(tag)
    if cmd == "rehearse":
        commit, work, expect = take("--commit") or "HEAD", take("--work"), take("--expect")
        if argv or not work:
            raise Refused("usage: repack.py rehearse [--commit <c>] --work <dir> [--expect <file>]", 2)
        return rehearse(commit, work, expect)
    raise Refused(f"no such command: {cmd} (stage, pack, notes, rehearse)", 2)


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except Refused as e:
        print(f"repack: {e}", file=sys.stderr)
        sys.exit(e.code)
