# Builds Drum Hero's 12 one-shots per kit from each kit's SFZ program: velocity 100, round robin 1, all its mics mixed to mono.
# Sources, licenses and the whole procedure: docs/drum-kits.md.
#   python3 -I build_kits.py <sfz clones dir> <out dir> <download cache dir> [kit id ...]
# macOS only (afconvert); stdlib Python, no packages. Writes <out>/<kit id>/<voice>.flac.
import array, concurrent.futures as cf, io, os, re, subprocess, sys, urllib.parse, urllib.request, wave
sys.path.insert(0, os.path.dirname(__file__))
import sfz

KITS_DIR, OUT, CACHE = sys.argv[1], sys.argv[2], sys.argv[3]
ONLY = sys.argv[4:]

HH = {'hhClosed': {4: 127}, 'hhOpen': {4: 0}, 'hhPedal': {4: 127}}
HH_KARORYFER = {'hhOpen': {4: 127}}  # these read CC4 as openness
GM = dict(kick=36, snare=38, rim=40, hhClosed=42, hhOpen=46, hhPedal=44, t1=48, t2=45, t3=43, crash=49, ride=51, bell=53)
KITS = [
    dict(id='sm', repo='SMDrums', sfz='Programs/SM_Drums_kit.sfz',
         notes=dict(GM, rim=39, hhPedal=50, crash=56, ride=62, bell=63)),
    dict(id='virtuosity', repo='virtuosity_drums', sfz='Programs/01-basic-kit.sfz',
         notes=dict(GM, t2=41, t3=41), pitch={'t3': 0.82}),
    dict(id='unruly', hh=HH_KARORYFER, repo='karoryfer.unruly-drums', sfz='Programs/01-kit-sticks.sfz', notes=dict(GM, t1=47, t2=45, t3=41)),
    dict(id='swirly', hh=HH_KARORYFER, repo='karoryfer.swirly-drums', sfz='Programs/Basic_kit.sfz', notes=dict(GM, t1=47, t2=45, t3=41), skip=['bell']),
    dict(id='gogodze', hh=HH_KARORYFER, repo='karoryfer.gogodze-phu-vol-ii', sfz='Programs/Kit.sfz', notes=dict(GM, t1=45, t2=43, t3=41),
         skip=['crash', 'ride', 'bell']),
    dict(id='naked', repo='WilkinsonAudio.NakedDrums', sfz='Wilkinson Audio/Naked Drums/User/Naked Drums GM.sfz', notes=dict(GM, t2=47, t3=43)),
    dict(id='muldjord', repo='DrumGizmo.MuldjordKit', sfz='DrumGizmo/MuldjordKit/Stereo/DrumGizmo MuldjordKit.sfz',
         notes=dict(GM, t2=47, t3=41), exclude='Trigger', skip=['rim', 'hhPedal']),
]
MAXLEN = dict(kick=1.0, snare=1.0, rim=.8, hhClosed=.5, hhOpen=2.0, hhPedal=.5, t1=1.6, t2=1.6, t3=1.6, crash=3.5, ride=2.5, bell=2.5)
PEAK = dict(hhClosed=.6, hhOpen=.6, hhPedal=.45, crash=.7, ride=.55, bell=.6)


def fetch(repo, rel):
    dst = os.path.join(CACHE, repo, rel)
    if not os.path.exists(dst):
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        url = f'https://raw.githubusercontent.com/sfzinstruments/{repo}/HEAD/{urllib.parse.quote(rel)}'
        data = urllib.request.urlopen(url, timeout=60).read()
        if data.startswith(b'version https://git-lfs'):
            url = url.replace('raw.githubusercontent.com', 'media.githubusercontent.com/media')
            data = urllib.request.urlopen(url, timeout=120).read()
        open(dst, 'wb').write(data)
    wav = dst + '.wav'
    if not os.path.exists(wav):
        subprocess.run(['afconvert', '-f', 'WAVE', '-d', 'LEI16', dst, wav], check=True, capture_output=True)
    return wav


def read(path):
    b = bytearray(open(path, 'rb').read())
    i = b.find(b'fmt ') + 8
    if b[i:i + 2] == b'\xfe\xff':
        b[i:i + 2] = b'\x01\x00'
    with wave.open(io.BytesIO(bytes(b))) as f:
        ch, sr, n = f.getnchannels(), f.getframerate(), f.getnframes()
        a = array.array('h', f.readframes(n))
    return [sum(a[i * ch:(i + 1) * ch]) / ch / 32768 for i in range(n)], sr


def write_flac(samples, sr, path):
    data = array.array('h', (max(-32767, min(32767, int(x * 32767))) for x in samples))
    tmp = path + '.wav'
    with wave.open(tmp, 'wb') as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(sr); f.writeframes(data.tobytes())
    subprocess.run(['afconvert', '-f', 'flac', '-d', 'flac', tmp, path], check=True, capture_output=True)
    os.remove(tmp)


for kit in KITS:
    if ONLY and kit['id'] not in ONLY:
        continue
    base = os.path.join(KITS_DIR, kit['repo'])
    regs = sfz.regions(os.path.join(base, kit['sfz']))
    os.makedirs(os.path.join(OUT, kit['id']), exist_ok=True)
    print(f"== {kit['id']}")
    for voice, note in kit['notes'].items():
        if voice in kit.get('skip', []):
            continue
        hits = [r for r in sfz.sounding(regs, note, 100, kit.get('hh', HH).get(voice, HH.get(voice))) if kit.get('exclude', '\0') not in r['sample']]
        if not hits:
            print(f'  {voice:9} NOTHING on note {note}')
            continue
        rels = [os.path.relpath(sfz.sample_path(r), base) for r in hits]
        with cf.ThreadPoolExecutor(8) as ex:
            wavs = list(ex.map(lambda rel: fetch(kit['repo'], rel), rels))
        mix, sr = [], 44100
        for r, w in zip(hits, wavs):
            s, sr = read(w)
            g = 10 ** (sum(float(r.get(k, 0)) for k in ('volume', 'group_volume', 'master_volume', 'global_volume')) / 20) * float(r.get('amplitude', 100)) / 100
            off = int(float(r.get('offset', 0)))
            s = s[off:]
            if len(s) > len(mix):
                mix += [0.0] * (len(s) - len(mix))
            for i, x in enumerate(s):
                mix[i] += x * g
        p = kit.get('pitch', {}).get(voice)
        if p:  # slower playback = lower pitch, linear interpolation
            mix = [mix[int(i * p)] * (1 - (i * p) % 1) + mix[min(int(i * p) + 1, len(mix) - 1)] * ((i * p) % 1) for i in range(int(len(mix) / p) - 1)]
        peak = max(abs(x) for x in mix) or 1
        start = max(0, next(i for i, x in enumerate(mix) if abs(x) > peak * 0.02) - int(sr * 0.001))
        end = max(i for i, x in enumerate(mix) if abs(x) > peak * 0.001)
        seg = mix[start:min(end + 1, start + int(sr * MAXLEN[voice]))]
        fade = int(len(seg) * 0.3)
        for i in range(fade):
            seg[len(seg) - fade + i] *= (1 - i / fade) ** 2
        g = PEAK.get(voice, .9) / max(abs(x) for x in seg)
        write_flac([x * g for x in seg], sr, os.path.join(OUT, kit['id'], f'{voice}.flac'))
        print(f'  {voice:9} note {note} {len(hits)} mics  start {start / sr * 1000:5.1f} ms  len {len(seg) / sr:.2f}s')
