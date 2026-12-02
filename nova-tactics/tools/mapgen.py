#!/usr/bin/env python3
"""NOVA TACTICS map authoring tool.

Maps are painted with a tiny rectangle DSL, validated for connectivity and
exported to src/maps/layouts.ts as ASCII grids (+ height and roof rects).
Run:  python3 tools/mapgen.py [--png outdir]

Legend (one char per 3 m cell):
  #  solid wall            .  floor             A B C  plant sites
  a  attacker spawn        d  defender spawn    b / e  spawn barrier (atk/def)
  k  low crate (1 m)       K  tall crate (2.2 m) p  pillar
  |  thin wall (N-S)       -  thin wall (E-W)   =  low railing
  /  ramp (auto)           D  closable door     T t U u  teleporter pairs
  O  one-way door          w  water/void floor (decor only, walkable)
"""
import json
import sys
from collections import deque

WALK = set('.ABCadbekKp|-=/DTtUuOw')  # cells that have a floor
BLOCK_NAV = set('#kKp|-=')


class Map:
    def __init__(self, id, w, h):
        self.id = id
        self.w, self.h = w, h
        self.g = [['#'] * w for _ in range(h)]
        self.heights = []  # (x0,z0,x1,z1,h)
        self.roofs = []  # (x0,z0,x1,z1,h)
        self.meta = {}

    def rect(self, x0, z0, x1, z1, ch='.'):
        for z in range(min(z0, z1), max(z0, z1) + 1):
            for x in range(min(x0, x1), max(x0, x1) + 1):
                if 0 <= x < self.w and 0 <= z < self.h:
                    self.g[z][x] = ch

    def cell(self, x, z, ch):
        self.g[z][x] = ch

    def cells(self, pts, ch):
        for x, z in pts:
            self.g[z][x] = ch

    def hrect(self, x0, z0, x1, z1, h):
        self.heights.append((min(x0, x1), min(z0, z1), max(x0, x1), max(z0, z1), h))

    def roof(self, x0, z0, x1, z1, h=5.0):
        self.roofs.append((min(x0, x1), min(z0, z1), max(x0, x1), max(z0, z1), h))

    def height_at(self, x, z):
        hh = 0
        for (x0, z0, x1, z1, h) in self.heights:
            if x0 <= x <= x1 and z0 <= z <= z1:
                hh = h
        return hh

    def rows(self):
        return [''.join(r) for r in self.g]

    # ---------------------------------------------------------- validation
    def ramp_heights(self):
        """Ramp cell heights: pick the axis with the shorter run (tie -> z), interpolate between floor ends."""
        rh = {}
        for z in range(self.h):
            for x in range(self.w):
                if self.g[z][x] != '/':
                    continue
                cands = []
                for dx, dz in ((1, 0), (0, 1)):
                    a = (x, z)
                    while 0 <= a[0] < self.w and 0 <= a[1] < self.h and self.g[a[1]][a[0]] == '/':
                        a = (a[0] - dx, a[1] - dz)
                    b = (x, z)
                    while 0 <= b[0] < self.w and 0 <= b[1] < self.h and self.g[b[1]][b[0]] == '/':
                        b = (b[0] + dx, b[1] + dz)
                    ok = all(0 <= p[0] < self.w and 0 <= p[1] < self.h and self.g[p[1]][p[0]] in WALK and self.g[p[1]][p[0]] != '/' for p in (a, b))
                    if not ok:
                        continue
                    ha, hb = self.height_at(*a), self.height_at(*b)
                    if ha == hb:
                        continue
                    n = (b[0] - a[0]) + (b[1] - a[1]) - 1
                    t = ((x - a[0]) + (z - a[1]) - 0.5) / n
                    cands.append((n, 0 if dz else 1, (ha + (hb - ha) * t, dx, ha, hb)))
                if cands:
                    cands.sort()
                    rh[(x, z)] = cands[0][2]
        return rh

    def walk_h(self, x, z, rh):
        if (x, z) in rh:
            return rh[(x, z)][0]
        return self.height_at(x, z)

    def reach(self, start):
        rh = self.ramp_heights()
        seen = {start}
        q = deque([start])
        while q:
            x, z = q.popleft()
            for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, nz = x + dx, z + dz
                if not (0 <= nx < self.w and 0 <= nz < self.h):
                    continue
                c = self.g[nz][nx]
                if c not in WALK or c in BLOCK_NAV or (nx, nz) in seen:
                    continue
                lim = 1.05 if ((nx, nz) in rh or (x, z) in rh) else 0.75
                if abs(self.walk_h(nx, nz, rh) - self.walk_h(x, z, rh)) > lim:
                    continue
                seen.add((nx, nz))
                q.append((nx, nz))
        return seen

    def find(self, ch):
        return [(x, z) for z in range(self.h) for x in range(self.w) if self.g[z][x] == ch]

    def validate(self):
        errs = []
        rows = self.rows()
        assert all(len(r) == self.w for r in rows)
        a = self.find('a')
        if not a:
            return ['no attacker spawn']
        seen = self.reach(a[0])
        for ch in 'dABC':
            pts = self.find(ch)
            if pts and not any(p in seen for p in pts):
                errs.append(f'{ch} unreachable from attacker spawn')
        # ramps must resolve
        rh = self.ramp_heights()
        for p in self.find('/'):
            if p not in rh:
                errs.append(f'ramp at {p} has no height gradient')
        # border must be walls
        for x in range(self.w):
            if self.g[0][x] != '#' or self.g[self.h - 1][x] != '#':
                errs.append('open border row')
                break
        unreachable_floor = [p for p in ((x, z) for z in range(self.h) for x in range(self.w)) if self.g[p[1]][p[0]] in WALK and self.g[p[1]][p[0]] not in BLOCK_NAV and p not in seen]
        if len(unreachable_floor) > 0:
            errs.append(f'{len(unreachable_floor)} unreachable floor cells e.g. {unreachable_floor[:6]}')
        return errs

    def export(self):
        return {'id': self.id, 'w': self.w, 'h': self.h, 'rows': self.rows(), 'heights': self.heights, 'roofs': self.roofs, **self.meta}

    def png(self, path):
        from PIL import Image, ImageDraw
        s = 12
        im = Image.new('RGB', (self.w * s, self.h * s), (20, 20, 24))
        d = ImageDraw.Draw(im)
        rh = self.ramp_heights()
        col = {'#': (60, 60, 70), 'A': (220, 120, 60), 'B': (60, 140, 230), 'C': (180, 80, 220), 'a': (230, 70, 90), 'd': (70, 200, 230), 'b': (255, 60, 60), 'e': (60, 255, 255),
               'k': (140, 100, 60), 'K': (100, 70, 40), 'p': (200, 200, 200), '|': (250, 250, 120), '-': (250, 250, 120), '=': (180, 180, 120), '/': (120, 220, 120),
               'D': (255, 0, 255), 'T': (0, 255, 160), 't': (0, 200, 120), 'U': (255, 200, 0), 'u': (200, 150, 0), 'O': (255, 120, 255), 'w': (40, 90, 160)}
        for z in range(self.h):
            for x in range(self.w):
                c = self.g[z][x]
                if c == '.':
                    hgt = self.walk_h(x, z, rh)
                    v = int(110 + hgt * 28)
                    rgb = (v, v, v)
                else:
                    rgb = col.get(c, (255, 0, 0))
                d.rectangle([x * s, z * s, x * s + s - 1, z * s + s - 1], fill=rgb)
        for (x0, z0, x1, z1, h) in self.roofs:
            d.rectangle([x0 * s, z0 * s, x1 * s + s - 1, z1 * s + s - 1], outline=(255, 255, 0))
        im.save(path)


MAPS = []


def frostpeak():
    m = Map('frostpeak', 40, 34)
    # defender spawn & north corridors
    m.rect(13, 1, 26, 4, 'd')
    m.rect(5, 3, 12, 4, '.')
    m.rect(27, 3, 34, 4, '.')
    m.cells([(12, 3), (12, 4), (27, 3), (27, 4)], 'e')
    m.rect(5, 5, 7, 6, '.')
    m.rect(32, 5, 34, 6, '.')
    # A site (west) with raised back platform
    m.rect(2, 7, 12, 14, 'A')
    m.hrect(2, 7, 6, 9, 1)
    m.cells([(7, 7), (7, 8), (7, 9)], '/')
    m.cells([(10, 9), (4, 12), (9, 13)], 'k')
    m.cells([(11, 11), (11, 12)], 'K')
    # B site (east) partially inside a hangar
    m.rect(27, 7, 37, 14, 'B')
    m.roof(32, 7, 37, 10, 5.5)
    m.cells([(30, 9), (35, 12), (28, 13)], 'k')
    m.cells([(33, 11), (34, 11)], 'K')
    m.cell(31, 12, 'p')
    # mid: north lane from def spawn, courtyard with raised walkway
    m.rect(18, 5, 21, 11, '.')
    m.cells([(18, 5), (19, 5), (20, 5), (21, 5)], 'e')
    m.rect(15, 12, 24, 20, '.')
    m.hrect(17, 15, 22, 17, 2)
    m.cells([(17, 13), (18, 13), (17, 14), (18, 14)], '/')
    m.cells([(21, 18), (22, 18), (21, 19), (22, 19)], '/')
    m.cells([(15, 12), (24, 12), (24, 20), (15, 20)], 'k')
    # A link (short A) with blast door
    m.rect(9, 15, 14, 16, '.')
    m.cells([(13, 15), (13, 16)], 'D')
    m.roof(9, 15, 14, 16, 4.5)
    # B garage (short B) with blast door
    m.rect(25, 15, 30, 17, '.')
    m.rect(27, 14, 30, 14, 'B')
    m.cells([(26, 15), (26, 16), (26, 17)], 'D')
    m.roof(25, 15, 30, 17, 4.5)
    m.cell(29, 16, 'k')
    # A long (west corridor) & B long (east corridor)
    m.rect(2, 15, 5, 27, '.')
    m.cells([(3, 19), (4, 22)], 'k')
    m.cell(4, 19, 'K')
    m.rect(34, 15, 37, 27, '.')
    m.cells([(35, 18), (36, 23)], 'k')
    m.cell(35, 23, 'K')
    m.cells([(34, 20), (34, 21)], '|')
    # lobbies
    m.rect(2, 24, 12, 27, '.')
    m.rect(27, 24, 37, 27, '.')
    m.cells([(8, 25), (31, 25)], 'k')
    # mid south
    m.rect(16, 21, 23, 27, '.')
    m.cells([(19, 23), (20, 23)], '-')
    m.cell(17, 25, 'k')
    # connect lobbies to mid south through windows
    m.rect(13, 25, 15, 26, '.')
    m.rect(24, 25, 26, 26, '.')
    # attacker spawn
    m.rect(13, 29, 26, 32, 'a')
    m.rect(8, 28, 12, 30, '.')
    m.rect(27, 28, 31, 30, '.')
    m.rect(8, 27, 9, 27, '.')
    m.rect(30, 27, 31, 27, '.')
    m.rect(18, 28, 21, 28, 'b')
    m.cells([(12, 29), (12, 30), (27, 29), (27, 30)], 'b')
    m.meta = {'name': 'BUZUL ZİRVESİ', 'theme': 'snow', 'mechanic': 'door', 'desc': 'Kar fırtınası altındaki terk edilmiş bir dağ araştırma istasyonu. Hangar ve geçitlerde kapanabilen patlama kapıları var.'}
    return m


def neon():
    m = Map('neon', 42, 34)
    m.rect(14, 1, 27, 4, 'd')
    m.cells([(14, 5), (15, 5), (26, 5), (27, 5)], 'e')
    m.rect(14, 5, 15, 8, '.')
    m.rect(26, 5, 27, 8, '.')
    # A site: plaza west with elevated train platform
    m.rect(2, 3, 12, 12, 'A')
    m.rect(12, 6, 15, 8, '.')
    m.hrect(2, 3, 12, 5, 2)
    m.cells([(5, 6), (6, 6), (5, 7), (6, 7)], '/')
    m.cells([(9, 9), (3, 10), (10, 11)], 'k')
    m.cells([(8, 4), (9, 4)], 'K')
    m.rect(2, 13, 6, 22, '.')  # A long (street)
    m.cells([(3, 16), (5, 19)], 'k')
    m.cell(4, 16, 'K')
    # neon arcade (A short) roofed
    m.rect(8, 14, 13, 19, '.')
    m.roof(8, 14, 13, 19, 4.8)
    m.cells([(10, 16), (11, 16)], '|')
    m.rect(9, 13, 11, 13, 'A')
    # mid: market street with teleporters
    m.rect(16, 9, 25, 22, '.')
    m.rect(19, 5, 22, 8, '.')
    m.cells([(19, 5), (20, 5), (21, 5), (22, 5)], 'e')
    m.cells([(17, 12), (24, 18), (20, 15), (21, 15)], 'k')
    m.cell(20, 15, 'K')
    m.hrect(16, 19, 19, 22, 1)
    m.cells([(16, 18), (17, 18), (18, 18), (19, 18)], '/')
    m.cell(17, 10, 'T')
    m.cell(24, 21, 't')
    m.rect(14, 15, 15, 16, '.')
    m.rect(26, 14, 27, 15, '.')
    # B site: rooftop garden on a raised block east
    m.rect(28, 4, 39, 13, 'B')
    m.rect(26, 9, 27, 11, '.')
    m.hrect(33, 4, 39, 8, 1)
    m.cells([(33, 9), (34, 9), (35, 9)], '/')
    m.cells([(29, 6), (31, 11), (37, 11)], 'k')
    m.cells([(36, 5), (37, 5)], 'K')
    m.cell(30, 9, 'p')
    m.rect(28, 14, 32, 19, '.')  # B short
    m.rect(28, 14, 32, 14, 'B')
    m.roof(28, 15, 32, 19, 4.6)
    m.cell(30, 17, 'k')
    m.rect(35, 14, 39, 24, '.')  # B long
    m.cells([(36, 18), (38, 21)], 'k')
    m.cells([(37, 18)], 'K')
    m.rect(33, 21, 34, 22, '.')
    # south lobbies
    m.rect(2, 23, 14, 26, '.')
    m.rect(27, 23, 39, 26, '.')
    m.rect(15, 23, 26, 25, '.')
    m.cells([(11, 24), (30, 24), (20, 24)], 'k')
    m.rect(28, 20, 32, 22, '.')
    m.rect(13, 20, 15, 22, '.')
    # attacker spawn
    m.rect(14, 28, 27, 32, 'a')
    m.rect(19, 26, 22, 27, '.')
    m.cells([(19, 27), (20, 27), (21, 27), (22, 27)], 'b')
    m.rect(9, 27, 13, 29, '.')
    m.rect(28, 27, 32, 29, '.')
    m.cells([(13, 28), (13, 29), (28, 28), (28, 29)], 'b')
    m.rect(9, 26, 10, 26, '.')
    m.rect(31, 26, 32, 26, '.')
    m.meta = {'name': 'NEON ŞEHİR', 'theme': 'neon', 'mechanic': 'teleport', 'desc': 'Gece yarısı yağmuruyla ıslanmış neon bir sokak pazarı. Orta sokakta iki ışınlanma kapısı karşı uçları birbirine bağlar.'}
    return m


def temple():
    m = Map('temple', 40, 36)
    m.rect(13, 1, 26, 4, 'd')
    m.cells([(13, 5), (14, 5), (25, 5), (26, 5)], 'e')
    m.rect(13, 5, 14, 9, '.')
    m.rect(25, 5, 26, 9, '.')
    # A: elevated temple courtyard reached by stairs
    m.rect(2, 6, 11, 15, 'A')
    m.hrect(2, 6, 11, 15, 3)
    m.rect(12, 8, 14, 9, '.')
    m.hrect(12, 8, 12, 9, 3)
    m.cells([(13, 8), (13, 9)], '/')
    m.hrect(14, 8, 14, 9, 2)
    m.hrect(13, 5, 14, 7, 2)
    m.hrect(13, 1, 26, 4, 2)
    m.hrect(25, 5, 26, 9, 2)
    m.hrect(13, 9, 14, 9, 2)
    m.cells([(4, 9), (9, 12), (5, 14)], 'k')
    m.cells([(8, 8), (8, 9)], 'K')
    m.cells([(3, 7), (10, 7), (3, 14), (10, 14)], 'p')
    # A main stairs from the south (long A)
    m.rect(4, 16, 7, 18, '/')
    m.rect(3, 19, 8, 28, '.')
    m.cells([(4, 22), (7, 25)], 'k')
    m.cell(5, 22, 'K')
    # A short: collapsed gallery from mid (one-way drop door)
    m.rect(9, 17, 15, 18, '.')
    m.hrect(9, 17, 10, 18, 3)
    m.cells([(11, 17), (11, 18), (12, 17), (12, 18)], '/')
    m.cells([(10, 16), (9, 16)], 'A')
    m.hrect(9, 16, 10, 16, 3)
    m.cells([(14, 17), (14, 18)], 'O')
    m.roof(9, 17, 15, 18, 3.6)
    # mid: sunken arena with pillars
    m.rect(16, 10, 23, 21, '.')
    m.rect(19, 5, 20, 9, '.')
    m.hrect(19, 5, 20, 9, 2)
    m.cells([(19, 5), (20, 5)], 'e')
    m.hrect(16, 10, 23, 10, 2)
    m.cells([(19, 11), (20, 11)], '/')
    m.hrect(16, 11, 18, 11, 2)
    m.hrect(21, 11, 23, 11, 2)
    m.cells([(16, 11), (17, 11), (18, 11), (21, 11), (22, 11), (23, 11)], '#')
    m.cells([(16, 10), (17, 10), (22, 10), (23, 10)], '#')
    m.cells([(17, 14), (22, 14), (17, 18), (22, 18)], 'p')
    m.cells([(19, 16), (20, 16)], 'k')
    # B: sunken ritual pit east, lower than surroundings
    m.rect(28, 8, 37, 17, 'B')
    m.rect(27, 6, 29, 9, '.')
    m.hrect(25, 5, 29, 7, 2)
    m.cells([(27, 8), (28, 8), (29, 8)], '/')
    m.hrect(27, 9, 29, 9, 0)
    m.cells([(31, 11), (35, 14), (29, 15)], 'k')
    m.cells([(34, 10), (34, 11)], 'K')
    m.cells([(32, 13), (36, 9)], 'p')
    m.rect(24, 14, 27, 16, '.')  # B short from mid
    m.roof(24, 14, 27, 16, 4.2)
    m.rect(33, 18, 36, 28, '.')  # B long
    m.cells([(34, 21), (35, 25)], 'k')
    m.cell(35, 21, 'K')
    m.cells([(33, 23), (33, 24)], '|')
    # south
    m.rect(3, 26, 13, 29, '.')
    m.rect(26, 26, 36, 29, '.')
    m.rect(16, 22, 23, 29, '.')
    m.rect(14, 27, 15, 28, '.')
    m.rect(24, 27, 25, 28, '.')
    m.cells([(19, 24), (20, 24)], '-')
    m.cells([(10, 27), (29, 27), (17, 26)], 'k')
    # attacker spawn
    m.rect(13, 31, 26, 34, 'a')
    m.rect(18, 30, 21, 30, 'b')
    m.rect(9, 30, 12, 32, '.')
    m.rect(27, 30, 30, 32, '.')
    m.cells([(12, 31), (12, 32), (27, 31), (27, 32)], 'b')
    m.rect(9, 29, 10, 29, '.')
    m.rect(29, 29, 30, 29, '.')
    m.meta = {'name': 'KUM TAPINAĞI', 'theme': 'desert', 'mechanic': 'oneway', 'oneWayDir': 'e', 'desc': 'Kum fırtınalarına gömülmüş bir güneş tapınağı. A sitesinden ortaya inen çökmüş galeride sadece tek yönde geçilebilen bir enerji perdesi var.'}
    return m


def harbor():
    m = Map('harbor', 44, 34)
    m.rect(15, 1, 28, 4, 'd')
    m.cells([(15, 5), (16, 5), (27, 5), (28, 5)], 'e')
    m.rect(15, 5, 16, 7, '.')
    m.rect(27, 5, 28, 7, '.')
    # A: container yard with stacked containers (west)
    m.rect(2, 4, 13, 14, 'A')
    m.rect(13, 6, 15, 7, '.')
    m.cells([(4, 6), (5, 6), (9, 9), (9, 10), (4, 12), (11, 12)], 'K')
    m.cells([(6, 9), (7, 11), (11, 6), (3, 9)], 'k')
    m.rect(2, 15, 6, 25, '.')  # A long (quay)
    m.cells([(3, 18), (5, 22)], 'K')
    m.cells([(4, 18), (3, 22)], 'k')
    m.rect(8, 15, 13, 19, '.')  # A short: warehouse with rolling gate
    m.roof(8, 15, 13, 19, 5)
    m.cells([(10, 14), (11, 14)], 'A')
    m.cells([(10, 17), (11, 17)], 'k')
    m.cells([(14, 16), (14, 17)], 'D')
    m.rect(14, 16, 15, 17, '.')
    m.cells([(14, 16), (14, 17)], 'D')
    # mid: crane yard with elevated gantry
    m.rect(16, 8, 27, 21, '.')
    m.rect(20, 5, 23, 7, '.')
    m.cells([(20, 5), (21, 5), (22, 5), (23, 5)], 'e')
    m.hrect(19, 12, 24, 14, 2)
    m.cells([(19, 15), (20, 15), (19, 16), (20, 16)], '/')
    m.cells([(23, 10), (24, 10), (23, 11), (24, 11)], '/')
    m.cells([(17, 9), (26, 9), (17, 19), (26, 19)], 'K')
    m.cells([(18, 17), (25, 17)], 'k')
    # B: docked ship deck (raised) east
    m.rect(30, 5, 41, 15, 'B')
    m.hrect(33, 5, 41, 15, 2)
    m.cells([(31, 8), (32, 8), (31, 9), (32, 9)], '/')
    m.cells([(31, 12), (32, 12), (31, 13), (32, 13)], '/')
    m.rect(28, 9, 29, 11, '.')
    m.cells([(35, 8), (38, 12), (36, 13)], 'k')
    m.cells([(37, 7), (38, 7)], 'K')
    m.cell(35, 11, 'p')
    m.rect(28, 16, 33, 20, '.')  # B short: customs office
    m.roof(28, 16, 33, 20, 4.6)
    m.rect(30, 15, 32, 15, 'B')
    m.cells([(31, 18)], 'k')
    m.cells([(29, 18), (29, 19)], '|')
    m.rect(36, 16, 41, 26, '.')  # B long (pier)
    m.cells([(37, 19), (40, 22)], 'K')
    m.cells([(38, 19)], 'k')
    m.rect(34, 22, 35, 23, '.')
    # south
    m.rect(2, 24, 15, 27, '.')
    m.rect(28, 24, 41, 27, '.')
    m.rect(16, 22, 27, 26, '.')
    m.cells([(10, 25), (33, 25), (21, 24)], 'k')
    m.cell(22, 24, 'K')
    m.rect(28, 21, 33, 23, '.')
    m.rect(13, 20, 15, 23, '.')
    # attacker spawn
    m.rect(15, 29, 28, 32, 'a')
    m.rect(20, 27, 23, 28, '.')
    m.cells([(20, 28), (21, 28), (22, 28), (23, 28)], 'b')
    m.rect(10, 28, 14, 30, '.')
    m.rect(29, 28, 33, 30, '.')
    m.cells([(14, 29), (14, 30), (29, 29), (29, 30)], 'b')
    m.rect(10, 27, 11, 27, '.')
    m.rect(32, 27, 33, 27, '.')
    m.meta = {'name': 'FIRTINA LİMANI', 'theme': 'harbor', 'mechanic': 'door', 'desc': 'Sağanak yağmur altında konteyner istifleri ve demirli bir yük gemisi. Depoya açılan kepenk kapatılıp açılabilir.'}
    return m


def station():
    m = Map('station', 40, 34)
    m.rect(13, 1, 26, 4, 'd')
    m.cells([(13, 5), (14, 5), (25, 5), (26, 5)], 'e')
    m.rect(13, 5, 14, 8, '.')
    m.rect(25, 5, 26, 8, '.')
    # A: reactor chamber (west) roofed
    m.rect(2, 4, 11, 13, 'A')
    m.roof(2, 4, 11, 13, 6)
    m.rect(11, 7, 13, 8, '.')
    m.cells([(6, 8), (7, 8), (6, 9), (7, 9)], 'K')
    m.cells([(3, 5), (10, 5), (3, 12), (10, 12)], 'p')
    m.cells([(4, 10), (9, 6)], 'k')
    m.rect(2, 14, 5, 25, '.')  # A long: maintenance tunnel (roofed)
    m.roof(2, 14, 5, 25, 4)
    m.cells([(3, 18), (4, 21)], 'k')
    m.rect(7, 14, 12, 18, '.')  # A short: lab
    m.roof(7, 14, 12, 18, 4.5)
    m.cells([(8, 13), (9, 13)], 'A')
    m.cells([(10, 16), (10, 15)], '|')
    m.cell(8, 17, 'U')
    # mid: observation deck with central core
    m.rect(15, 9, 24, 21, '.')
    m.rect(19, 5, 20, 8, '.')
    m.cells([(19, 5), (20, 5)], 'e')
    m.rect(18, 13, 21, 16, '#')
    m.hrect(15, 9, 24, 11, 1)
    m.cells([(15, 12), (16, 12), (23, 12), (24, 12)], '/')
    m.cells([(16, 18), (23, 18)], 'k')
    m.rect(13, 15, 14, 16, '.')
    m.rect(25, 14, 26, 15, '.')
    # B: hangar bay east (open to space window)
    m.rect(28, 4, 37, 13, 'B')
    m.rect(26, 7, 27, 8, '.')
    m.hrect(33, 4, 37, 7, 1)
    m.cells([(33, 8), (34, 8)], '/')
    m.cells([(30, 6), (29, 11), (36, 11)], 'k')
    m.cells([(31, 9), (32, 9)], 'K')
    m.rect(28, 14, 33, 19, '.')  # B short
    m.roof(28, 14, 33, 19, 4.5)
    m.cells([(30, 13), (31, 13)], 'B')
    m.cells([(29, 16)], 'k')
    m.cell(31, 17, 'u')
    m.rect(35, 14, 37, 25, '.')  # B long
    m.roof(35, 14, 37, 25, 4)
    m.cells([(36, 18), (36, 22)], 'k')
    # south
    m.rect(2, 22, 13, 26, '.')
    m.rect(27, 22, 37, 26, '.')
    m.rect(15, 22, 24, 26, '.')
    m.rect(14, 24, 14, 25, '.')
    m.rect(25, 24, 26, 25, '.')
    m.cells([(9, 24), (30, 24), (19, 24)], 'k')
    m.cells([(20, 23), (19, 23)], '-')
    m.rect(28, 20, 33, 21, '.')
    m.rect(7, 19, 12, 21, '.')
    # attacker spawn
    m.rect(13, 29, 26, 32, 'a')
    m.rect(18, 27, 21, 28, '.')
    m.cells([(18, 28), (19, 28), (20, 28), (21, 28)], 'b')
    m.rect(8, 27, 12, 30, '.')
    m.rect(27, 27, 31, 30, '.')
    m.cells([(12, 29), (12, 30), (27, 29), (27, 30)], 'b')
    m.meta = {'name': 'YÖRÜNGE İSTASYONU', 'theme': 'space', 'mechanic': 'teleport', 'desc': 'Gezegenin yörüngesinde loş ışıklı bir araştırma istasyonu. A laboratuvarı ile B kısa arasında bir ışınlanma kapısı uzanır.'}
    return m


def bazaar():
    m = Map('bazaar', 46, 38)
    m.rect(17, 1, 28, 4, 'd')
    m.cells([(17, 5), (18, 5), (27, 5), (28, 5), (22, 5), (23, 5)], 'e')
    m.rect(17, 5, 18, 7, '.')
    m.rect(27, 5, 28, 7, '.')
    m.rect(22, 5, 23, 8, '.')
    # A: mosque-like courtyard with fountain (west)
    m.rect(2, 4, 12, 13, 'A')
    m.rect(12, 6, 17, 7, '.')
    m.rect(6, 8, 7, 9, 'K')  # fountain
    m.cells([(3, 5), (11, 5), (3, 12), (11, 12)], 'p')
    m.cells([(9, 11), (4, 7)], 'k')
    m.hrect(2, 4, 12, 5, 1)
    m.cells([(5, 6), (6, 6)], '/')
    m.cells([(4, 6), (7, 6), (8, 6), (9, 6), (10, 6), (3, 6), (2, 6), (11, 6), (12, 6)], 'A')
    # B: covered grand bazaar hall (center)
    m.rect(18, 12, 27, 20, 'B')
    m.roof(18, 12, 27, 20, 6)
    m.cells([(20, 14), (25, 14), (20, 18), (25, 18)], 'p')
    m.cells([(22, 16), (23, 16)], 'K')
    m.cells([(19, 17), (26, 13)], 'k')
    m.rect(22, 9, 23, 11, '.')
    # C: spice market square (east)
    m.rect(33, 4, 43, 13, 'C')
    m.rect(28, 6, 33, 7, '.')
    m.hrect(38, 4, 43, 7, 1)
    m.cells([(38, 8), (39, 8)], '/')
    m.cells([(35, 9), (41, 11), (34, 12)], 'k')
    m.cells([(40, 9), (40, 10)], 'K')
    # narrow alleys (1 cell) and covered passages
    m.rect(2, 14, 3, 28, '.')  # A long alley
    m.cells([(2, 19), (3, 23)], 'k')
    m.rect(6, 14, 7, 24, '.')  # A narrow
    m.roof(6, 16, 7, 21, 4)
    m.rect(8, 14, 9, 14, 'A')
    m.cells([(6, 13), (7, 13)], 'A')
    m.rect(10, 17, 17, 18, '.')  # A–B passage with one-way door
    m.cells([(14, 17), (14, 18)], 'O')
    m.roof(10, 17, 17, 18, 4)
    m.rect(13, 9, 17, 10, '.')  # mid north alley
    m.rect(17, 9, 21, 9, '.')
    m.rect(24, 9, 28, 9, '.')
    m.rect(28, 9, 32, 10, '.')
    m.rect(28, 17, 35, 18, '.')  # B–C passage
    m.cells([(31, 17), (31, 18)], 'O')
    m.roof(28, 17, 35, 18, 4)
    m.rect(36, 14, 37, 24, '.')  # C narrow
    m.roof(36, 16, 37, 21, 4)
    m.cells([(36, 13), (37, 13)], 'C')
    m.rect(42, 14, 43, 28, '.')  # C long alley
    m.cells([(43, 19), (42, 23)], 'k')
    m.rect(18, 21, 27, 26, '.')  # B main (south of hall)
    m.cells([(20, 23), (25, 23)], 'k')
    m.cells([(22, 21), (23, 21)], 'B')
    m.cells([(22, 24), (23, 24)], '-')
    # south streets
    m.rect(2, 26, 17, 29, '.')
    m.rect(28, 26, 43, 29, '.')
    m.rect(17, 27, 28, 29, '.')
    m.rect(6, 25, 7, 25, '.')
    m.rect(36, 25, 37, 25, '.')
    m.cells([(10, 27), (35, 27), (13, 28), (32, 28)], 'k')
    m.cells([(10, 28)], 'K')
    m.rect(14, 21, 17, 24, '.')
    m.rect(28, 21, 31, 24, '.')
    m.roof(14, 21, 17, 24, 4.2)
    m.roof(28, 21, 31, 24, 4.2)
    m.rect(14, 19, 15, 20, '.')
    m.rect(30, 19, 31, 20, '.')
    # attacker spawn
    m.rect(16, 32, 29, 36, 'a')
    m.rect(21, 30, 24, 31, '.')
    m.cells([(21, 31), (22, 31), (23, 31), (24, 31)], 'b')
    m.rect(11, 30, 15, 33, '.')
    m.rect(30, 30, 34, 33, '.')
    m.cells([(15, 32), (15, 33), (30, 32), (30, 33)], 'b')
    m.meta = {'name': 'ESKİ ÇARŞI', 'theme': 'bazaar', 'mechanic': 'oneway', 'oneWayDir': 'e', 'desc': 'İstanbul esintili kapalı çarşı, dar sokaklar ve baharat meydanı. Üç bomba bölgesi (A, B, C) ve dükkânların arasından geçen tek yönlü kapılar.'}
    return m


def range_map():
    m = Map('range', 36, 30)
    m.rect(2, 2, 33, 27, '.')
    m.rect(2, 22, 33, 27, 'a')
    m.rect(14, 3, 21, 9, 'A')  # spike practice site
    m.cells([(5, 12), (6, 12), (29, 12), (30, 12)], 'k')
    m.cells([(10, 14), (25, 14)], 'K')
    m.cells([(17, 15), (18, 15)], '-')
    m.hrect(26, 2, 33, 7, 2)
    m.cells([(26, 8), (27, 8), (28, 8)], '/')
    m.meta = {'name': 'ANTRENMAN ALANI', 'theme': 'range', 'mechanic': 'none', 'desc': 'Hareketli hedefler, sekme deseni duvarı ve bomba imha pratiği.'}
    return m


MAPS = [frostpeak(), neon(), temple(), harbor(), station(), bazaar(), range_map()]

if __name__ == '__main__':
    ok = True
    out = None
    if '--png' in sys.argv:
        out = sys.argv[sys.argv.index('--png') + 1]
    for m in MAPS:
        errs = m.validate()
        print(m.id, 'OK' if not errs else errs)
        ok &= not errs
        if out:
            m.png(f'{out}/map-{m.id}.png')
    data = [m.export() for m in MAPS]
    ts = '// AUTO-GENERATED by tools/mapgen.py — edit the generator, not this file.\n'
    ts += 'export interface MapLayout { id: string; w: number; h: number; rows: string[]; heights: number[][]; roofs: number[][]; name: string; theme: string; mechanic: string; desc: string; oneWayDir?: string; }\n'
    ts += 'export const LAYOUTS: MapLayout[] = ' + json.dumps(data, ensure_ascii=False, indent=1) + ';\n'
    with open('src/maps/layouts.ts', 'w') as f:
        f.write(ts)
    sys.exit(0 if ok else 1)
