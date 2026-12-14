"""Draw the app icons (stadium bowl + pitch, Neftchi green/yellow). Usage: python tools/make_icons.py public/icons"""
import sys, os
import numpy as np, cv2

def icon(size, maskable=False):
    S = size * 4  # supersample
    y, x = np.mgrid[0:S, 0:S].astype(np.float32)
    cx = cy = S / 2
    r = np.sqrt((x - cx) ** 2 + (y - S * 0.35) ** 2) / S
    top = np.array([0x36, 0x5a, 0x0f], np.float32)  # BGR of #0f5a36
    bot = np.array([0x11, 0x1a, 0x03], np.float32)  # BGR of #031a11
    k = np.clip(r * 1.4, 0, 1)[..., None]
    img = (top * (1 - k) + bot * k).astype(np.uint8)
    sc = 0.78 if maskable else 1.0
    def P(v): return int(round(v * S * sc + (1 - sc) * S / 2))
    def L(v): return max(1, int(round(v * S * sc)))
    AA = cv2.LINE_AA
    c = (P(0.5), P(0.5))
    # bowl
    cv2.ellipse(img, c, (L(0.36), L(0.40)), 0, 0, 360, (226, 236, 241), -1, AA)
    cv2.ellipse(img, c, (L(0.36), L(0.40)), 0, 0, 360, (24, 197, 245), L(0.025), AA)
    cv2.ellipse(img, c, (L(0.27), L(0.31)), 0, 0, 360, (58, 82, 180), -1, AA)  # running track
    cv2.ellipse(img, c, (L(0.22), L(0.26)), 0, 0, 360, (51, 141, 54), -1, AA)
    # pitch
    w, h = L(0.15), L(0.22)
    cv2.rectangle(img, (c[0] - w, c[1] - h), (c[0] + w, c[1] + h), (58, 154, 63), -1, AA)
    lw = max(2, L(0.008))
    cv2.rectangle(img, (c[0] - w, c[1] - h), (c[0] + w, c[1] + h), (255, 255, 255), lw, AA)
    cv2.line(img, (c[0] - w, c[1]), (c[0] + w, c[1]), (255, 255, 255), lw, AA)
    cv2.circle(img, c, L(0.045), (255, 255, 255), lw, AA)
    for s in (-1, 1):
        cv2.rectangle(img, (c[0] - L(0.07), c[1] + s * h), (c[0] + L(0.07), c[1] + s * (h - L(0.05))), (255, 255, 255), lw, AA)
    out = cv2.resize(img, (size, size), interpolation=cv2.INTER_AREA)
    if not maskable:
        # rounded corners for the non-maskable icon
        m = np.zeros((S, S), np.uint8)
        rr = int(S * 0.22)
        cv2.rectangle(m, (rr, 0), (S - rr, S), 255, -1)
        cv2.rectangle(m, (0, rr), (S, S - rr), 255, -1)
        for px, py in ((rr, rr), (S - rr, rr), (rr, S - rr), (S - rr, S - rr)):
            cv2.circle(m, (px, py), rr, 255, -1, AA)
        m = cv2.resize(m, (size, size), interpolation=cv2.INTER_AREA)
        out = np.dstack([out, m])
    return out

d = sys.argv[1]
os.makedirs(d, exist_ok=True)
cv2.imwrite(os.path.join(d, 'icon-192.png'), icon(192))
cv2.imwrite(os.path.join(d, 'icon-512.png'), icon(512))
cv2.imwrite(os.path.join(d, 'icon-maskable-512.png'), icon(512, True))
cv2.imwrite(os.path.join(d, 'apple-touch-icon.png'), icon(180, True))
print('ok')
