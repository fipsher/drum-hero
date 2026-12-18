# Minimal SFZ reader: enough to find which samples sound for a drum note at a velocity.
import os, re, sys

NOTE = {'c': 0, 'd': 2, 'e': 4, 'f': 5, 'g': 7, 'a': 9, 'b': 11}


def midi(v):
    v = v.strip().lower()
    if re.fullmatch(r'-?\d+', v):
        return int(v)
    m = re.fullmatch(r'([a-g])([#b]?)(-?\d+)', v)
    if not m:
        raise ValueError(v)
    n = NOTE[m[1]] + (1 if m[2] == '#' else -1 if m[2] == 'b' else 0)
    return n + (int(m[3]) + 1) * 12


def load(path, root, defines):
    """Text of an sfz with #include expanded and $defines substituted."""
    out = []
    text = open(path, encoding='utf-8', errors='replace').read()
    text = re.sub(r'/\*.*?\*/', '', text, flags=re.S)
    for line in text.splitlines():
        line = re.sub(r'//.*', '', line)
        for m in re.finditer(r'#define\s+(\$\w+)\s+(\S+)', line):
            defines[m[1]] = m[2]
        line = re.sub(r'#define\s+\$\w+\s+\S+', '', line)
        for k in sorted(defines, key=len, reverse=True):
            line = line.replace(k, defines[k])
        parts = re.split(r'#include\s+"([^"]+)"', line)
        for i, part in enumerate(parts):
            if i % 2 == 0:
                out.append(part)
                continue
            inc = os.path.join(root, part)
            if not os.path.exists(inc):
                inc = os.path.join(os.path.dirname(path), part)
            out.append(load(inc, root, defines))
    return '\n'.join(out)


def regions(path):
    root = os.path.dirname(path)
    text = load(path, root, {})
    tokens = re.split(r'(<\w+>)', text)
    ctrl, glob, master, group, res = {}, {}, {}, {}, []
    cur, kind = None, None
    for tok in tokens:
        h = re.fullmatch(r'<(\w+)>', tok)
        if h:
            kind = h[1]
            if kind == 'control':
                cur = ctrl = {}
            elif kind == 'global':
                cur = glob = {}
                master, group = {}, {}
            elif kind == 'master':
                cur = master = {}
                group = {}
            elif kind == 'group':
                cur = group = {}
            elif kind == 'region':
                cur = {}
                res.append((dict(glob), dict(master), dict(group), cur, dict(ctrl)))
            else:
                cur = {}
            continue
        if cur is None:
            continue
        # opcode=value, value runs until the next opcode
        for m in re.finditer(r'([A-Za-z_][\w]*)=(.*?)(?=\s+[A-Za-z_][\w]*=|\s*$)', tok.replace('\n', ' \n ')):
            cur[m[1]] = m[2].strip()
    out = []
    for g, ma, gr, r, c in res:
        o = {**g, **ma, **gr, **r}
        o['_ctrl'] = c
        o['_root'] = root
        out.append(o)
    return out


def sounding(regs, key, vel=100, cc=None):
    """Regions that play for `key` at `vel`: round robin 1, random 0, given CC values."""
    cc = cc or {}
    hits = []
    for r in regs:
        if 'sample' not in r or r['sample'].startswith('*') or r.get('trigger', 'attack') not in ('attack', 'first'):
            continue
        try:
            if 'key' in r:
                lo = hi = midi(r['key'])
            else:
                lo, hi = midi(r.get('lokey', '0')), midi(r.get('hikey', '127'))
        except ValueError:
            continue
        if not lo <= key <= hi:
            continue
        if not int(float(r.get('lovel', 1))) <= vel <= int(float(r.get('hivel', 127))):
            continue
        if int(float(r.get('seq_position', 1))) != 1:
            continue
        if not float(r.get('lorand', 0)) <= 0.01 < float(r.get('hirand', 1.01)):
            continue
        if 'sw_last' in r and midi(r['sw_last']) != midi(r.get('sw_default', '-1')):
            continue
        if any(k in r for k in ('sw_down', 'sw_up', 'sw_previous')):
            continue
        ok = True
        ctrl = {}
        for k, v in {**r['_ctrl'], **{k: v for k, v in r.items() if k.startswith('set_')}}.items():
            m = re.fullmatch(r'set_(hd)?cc(\d+)', k)
            if m:
                ctrl[int(m[2])] = float(v) * (127 if m[1] else 1)
        for k, v in r.items():
            m = re.fullmatch(r'(lo|hi)cc(\d+)', k)
            if m:
                n = int(m[2])
                val = cc.get(n, ctrl.get(n, 0))
                if m[1] == 'lo' and val < float(v) or m[1] == 'hi' and val > float(v):
                    ok = False
        if ok:
            hits.append(r)
    return hits


def sample_path(r):
    p = (r['_ctrl'].get('default_path', '') + r['sample']).replace('\\', '/')
    return os.path.normpath(os.path.join(r['_root'], p))


if __name__ == '__main__':
    regs = regions(sys.argv[1])
    for key in range(int(sys.argv[2]), int(sys.argv[3]) + 1):
        h = sounding(regs, key)
        if h:
            names = sorted({os.path.relpath(sample_path(r), os.path.dirname(sys.argv[1])) for r in h})
            print(key, len(h), names[0], '|', names[-1] if len(names) > 1 else '')
