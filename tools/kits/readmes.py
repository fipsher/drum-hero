# Writes README.md (source + license) into each built kit folder.
#   python3 -I readmes.py <out dir>
import os, sys
OUT = sys.argv[1]
K = {
 'sm': ('SM Drums', 'Scott McLean, Tod Stillwell, Suleiman Ali', 'Public domain (as listed by SFZ Instruments; the repository has no license file)', 'SMDrums'),
 'virtuosity': ('Virtuosity Drums', 'Versilian Studios and Karoryfer Samples', 'CC0 1.0', 'virtuosity_drums'),
 'unruly': ('Unruly Drums', 'Karoryfer Samples', 'CC0 1.0', 'karoryfer.unruly-drums'),
 'swirly': ('Swirly Drums', 'Karoryfer Samples', 'CC0 1.0', 'karoryfer.swirly-drums'),
 'gogodze': ('Gogodze Phu Vol II', 'Karoryfer Samples', 'CC0 1.0', 'karoryfer.gogodze-phu-vol-ii'),
 'naked': ('Naked Drums', 'Wilkinson Audio', 'CC BY 4.0 (credit required: "Naked Drums by Wilkinson Audio")', 'WilkinsonAudio.NakedDrums'),
 'muldjord': ('MuldjordKit', 'Lars Muldjord / DrumGizmo', 'CC BY 4.0 (credit required: "MuldjordKit by Lars Muldjord, DrumGizmo")', 'DrumGizmo.MuldjordKit'),
}
for id, (name, author, lic, repo) in K.items():
    d = os.path.join(OUT, id)
    if not os.path.isdir(d): continue
    open(os.path.join(d, 'README.md'), 'w').write(f"""# {name} (excerpt)

One-shots from **{name}** by {author}. License: {lic}.
https://github.com/sfzinstruments/{repo}

Rendered for Drum Hero from the kit's SFZ program: velocity 100, round robin 1, all its mics mixed to mono,
trimmed, faded and normalized. Sounds the kit lacks fall back to the app's Acoustic synth.
""")
