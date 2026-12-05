# Erzeugt die Töne für die Mitteilungen (WAV, 16 Bit, Mono, 44,1 kHz) nach ../../Schedule/www/sounds/.
# Alles wird hier berechnet, keine fremden Aufnahmen. Aufruf: python3 gen.py
import math, os, struct, wave

SR = 44100
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'Schedule', 'www', 'sounds')


def env(t, a, d):
    """Kurzer Anschlag a (s), danach exponentielles Abklingen mit Zeitkonstante d (s)."""
    if t < 0:
        return 0.0
    return (t / a if t < a else 1.0) * math.exp(-max(0.0, t - a) / d)


def note(buf, start, f, dur, amp, partials=((1, 1),), a=0.004, d=0.35, sweep=None):
    """Ton ab start (s): Teiltöne (Verhältnis, Lautstärke), optional Tonhöhe von f nach sweep gleitend."""
    i0 = int(start * SR)
    n = int(dur * SR)
    ph = [0.0] * len(partials)
    for i in range(n):
        t = i / SR
        ff = f if sweep is None else f + (sweep - f) * min(1.0, t / dur) ** 0.6
        e = env(t, a, d) * amp
        v = 0.0
        for j, (r, g) in enumerate(partials):
            ph[j] += 2 * math.pi * ff * r / SR
            v += g * math.sin(ph[j]) * (1.0 if r < 2.5 else math.exp(-t * 3 * r))
        k = i0 + i
        if k < len(buf):
            buf[k] += v * e


def write(name, buf):
    peak = max(1e-9, max(abs(x) for x in buf))
    g = 0.7 / peak
    fade = int(0.01 * SR)
    with wave.open(os.path.join(OUT, name + '.wav'), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        frames = bytearray()
        for i, x in enumerate(buf):
            if i > len(buf) - fade:
                x *= (len(buf) - i) / fade
            frames += struct.pack('<h', int(max(-1, min(1, x * g)) * 32767))
        w.writeframes(bytes(frames))


def make(sec):
    return [0.0] * int(sec * SR)


BELL = ((1, 1), (2.0, .5), (2.76, .35), (5.4, .18), (8.9, .08))
MARIMBA = ((1, 1), (3.99, .25), (10.6, .05))
SOFT = ((1, 1), (2, .2), (3, .06))

os.makedirs(OUT, exist_ok=True)

b = make(2.2); note(b, 0, 880, 2.2, 1, BELL, d=0.6); write('glocke', b)
b = make(1.6)
for i, f in enumerate([1568, 2093, 2637]):
    note(b, i * 0.07, f, 1.4, .8, ((1, 1), (2.01, .3), (3.98, .12)), d=0.28)
write('kristall', b)
b = make(1.3)
for i, f in enumerate([523.25, 659.25, 783.99, 1046.5]):
    note(b, i * 0.11, f, 0.9, 1 if i < 3 else 1.1, MARIMBA, d=0.18 if i < 3 else 0.35)
write('aufwaerts', b)
b = make(2.4)
note(b, 0, 392, 2.2, .9, SOFT, a=0.12, d=0.7); note(b, 0.32, 587.33, 2.0, .8, SOFT, a=0.12, d=0.75)
write('sanft', b)
b = make(0.9)
for s in (0, 0.22):
    note(b, s, 740, 0.2, 1, ((1, 1), (3, .18), (5, .06)), a=0.006, d=0.05)
write('puls', b)
b = make(1.0)
note(b, 0, 1400, 0.16, 1, ((1, 1),), a=0.002, d=0.05, sweep=520)
note(b, 0.2, 1700, 0.16, .7, ((1, 1),), a=0.002, d=0.05, sweep=650)
write('tropfen', b)
b = make(1.6)
BRASS = ((1, 1), (2, .55), (3, .35), (4, .2), (5, .1))
for i, f in enumerate([392, 523.25, 659.25]):
    note(b, i * 0.12, f, 0.25, .7, BRASS, a=0.02, d=0.15)
for f in (523.25, 659.25, 783.99):
    note(b, 0.38, f, 1.2, .55, BRASS, a=0.03, d=0.4)
write('fanfare', b)
print('ok', sorted(os.listdir(OUT)))
