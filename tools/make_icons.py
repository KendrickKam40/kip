"""Renders the app icons from Kip's SVG (the same drawing as KipArt in the iPhone app) with headless Chrome."""
import os
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'icons')
KOALA = '''
<circle cx="114" cy="134" r="27" fill="#ADB2CF"/><circle cx="226" cy="134" r="27" fill="#ADB2CF"/>
<circle cx="116" cy="136" r="15" fill="#F7CDD8"/><circle cx="224" cy="136" r="15" fill="#F7CDD8"/>
<path d="M170 124C218 124 242 150 242 184C242 220 214 240 170 240C126 240 98 220 98 184C98 150 122 124 170 124Z" fill="#C7CBE2"/>
<path d="M162 127Q165 113 171 124Q176 112 179 127Z" fill="#C7CBE2"/>
<ellipse cx="135" cy="186" rx="10.5" ry="13" fill="#23264A"/><ellipse cx="205" cy="186" rx="10.5" ry="13" fill="#23264A"/>
<circle cx="138.6" cy="180.5" r="4.3" fill="#FFF"/><circle cx="208.6" cy="180.5" r="4.3" fill="#FFF"/>
<circle cx="131.6" cy="191.6" r="2" fill="#FFF" opacity=".85"/><circle cx="201.6" cy="191.6" r="2" fill="#FFF" opacity=".85"/>
<ellipse cx="116" cy="207" rx="11" ry="6.5" fill="#F4B6C6" opacity=".8"/><ellipse cx="224" cy="207" rx="11" ry="6.5" fill="#F4B6C6" opacity=".8"/>
<ellipse cx="170" cy="191" rx="13.5" ry="16.5" fill="#4A4E7A"/><ellipse cx="165.5" cy="184" rx="3" ry="4.4" fill="#FFF" opacity=".3"/>
<path d="M162 215Q166 220 170 215Q174 220 178 215" fill="none" stroke="#4A4E7A" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
'''
BG = '#1C2040'  # LaunchBackground (dark), the same navy as the iPhone app icon

def svg(view):
    x, y, w = view
    cx, cy = x + w / 2, y + w / 2
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x} {y} {w} {w}" width="100%" height="100%">'
            f'<rect x="{x}" y="{y}" width="{w}" height="{w}" fill="{BG}"/>'
            f'<circle cx="{cx}" cy="{cy}" r="{w*0.44}" fill="#272B57" opacity=".7"/>{KOALA}</svg>')

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for name, size, view in [('icon-192.png', 192, (50, 54, 240)), ('icon-512.png', 512, (50, 54, 240)),
                             ('maskable-512.png', 512, (20, 24, 300)), ('apple-touch-icon.png', 180, (50, 54, 240))]:
        pg = b.new_page(viewport={'width': size, 'height': size})
        pg.set_content(f'<html><body style="margin:0">{svg(view)}</body></html>')
        pg.screenshot(path=os.path.join(OUT, name))
        pg.close()
    b.close()
print('icons written')
