"""Core-owned part of the exported 001 (no Application table): argv <001 sql> <out>."""
import re, sys
s = open(sys.argv[1], encoding='utf-8').read(); names = re.findall(r'^CREATE TABLE ("(?:items|logs)"\."(?!savedata")\w+") \(', s, re.M)
st = [x for x in re.split(r'(?<=;)\n', s) if not any(n in x for n in names)]
open(sys.argv[2], 'w', encoding='utf-8', newline='\n').write('\n'.join(st)); print(len(names), 'application tables left out')
