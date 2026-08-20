"""Build the Kazi Feed OEE dashboard explanation document (.docx)."""
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.section import WD_SECTION
from docx.oxml.ns import qn
from docx.oxml import OxmlElement
from PIL import Image
from pathlib import Path
import re

CARDS = Path('/Data/kazifeed_dashboard_oee/docs/cards')
OUT = Path('/Data/kazifeed_dashboard_oee/docs/Kazi_Feed_OEE_Dashboard_Explained.docx')

BLUE = RGBColor(0x1C, 0x5C, 0xAB)
DARK = RGBColor(0x1A, 0x1A, 0x1A)
GREY = RGBColor(0x60, 0x60, 0x60)
RED = RGBColor(0xB0, 0x2A, 0x2A)

doc = Document()
sec = doc.sections[0]
sec.top_margin = sec.bottom_margin = Inches(0.8)
sec.left_margin = sec.right_margin = Inches(0.85)

# base font
st = doc.styles['Normal']
st.font.name = 'Calibri'
st.font.size = Pt(11)
st.paragraph_format.space_after = Pt(8)
st.paragraph_format.line_spacing = 1.12

for name, size, color, bold in [('Heading 1', 20, BLUE, True), ('Heading 2', 15, DARK, True), ('Heading 3', 12, GREY, True)]:
    s = doc.styles[name]
    s.font.name = 'Calibri'
    s.font.size = Pt(size)
    s.font.color.rgb = color
    s.font.bold = bold

def shade(par, hexcolor):
    sh = OxmlElement('w:shd')
    sh.set(qn('w:val'), 'clear'); sh.set(qn('w:fill'), hexcolor)
    par._p.get_or_add_pPr().append(sh)

MARK = re.compile(r'(\*\*.+?\*\*|\*[^*\n]+?\*)')

def rich(par, text, size=11):
    """**bold** and *italic* markers inside plain text."""
    for part in MARK.split(text):
        if not part:
            continue
        if part.startswith('**') and part.endswith('**') and len(part) > 4:
            r = par.add_run(part[2:-2]); r.bold = True
        elif part.startswith('*') and part.endswith('*') and len(part) > 2:
            r = par.add_run(part[1:-1]); r.italic = True
        else:
            r = par.add_run(part)
        r.font.size = Pt(size)
    return par

def p(text='', size=11, space=8, italic=False, color=None):
    par = doc.add_paragraph()
    par.paragraph_format.space_after = Pt(space)
    rich(par, text, size)
    for r in par.runs:
        if italic: r.italic = True
        if color: r.font.color.rgb = color
    return par

def bullets(items):
    for it in items:
        par = doc.add_paragraph(style='List Bullet')
        par.paragraph_format.space_after = Pt(3)
        rich(par, it)

def note(text, color='FFF6E5'):
    par = doc.add_paragraph()
    par.paragraph_format.space_before = Pt(6)
    par.paragraph_format.space_after = Pt(10)
    par.paragraph_format.left_indent = Inches(0.12)
    par.paragraph_format.right_indent = Inches(0.12)
    rich(par, text, 10.5)
    shade(par, color)

def formula(text):
    par = doc.add_paragraph()
    par.alignment = WD_ALIGN_PARAGRAPH.CENTER
    par.paragraph_format.space_before = Pt(4)
    par.paragraph_format.space_after = Pt(10)
    r = par.add_run(text); r.bold = True; r.font.size = Pt(12); r.font.color.rgb = BLUE
    shade(par, 'F0F5FC')

def table(headers, rows, widths=None):
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = 'Table Grid'
    for i, h in enumerate(headers):
        c = t.rows[0].cells[i]
        c.text = ''
        r = c.paragraphs[0].add_run(h); r.bold = True; r.font.size = Pt(9.5)
        c.paragraphs[0].paragraph_format.space_after = Pt(2)
        shade(c.paragraphs[0], 'EDF2F9')
    for row in rows:
        cells = t.add_row().cells
        for i, v in enumerate(row):
            cells[i].text = ''
            par = cells[i].paragraphs[0]
            par.paragraph_format.space_after = Pt(2)
            rich(par, str(v), 9.5)
    # keep small tables from breaking across a page
    for ri, row in enumerate(t.rows):
        trPr = row._tr.get_or_add_trPr()
        cs = OxmlElement('w:cantSplit'); trPr.append(cs)
        if len(t.rows) <= 9 and ri < len(t.rows) - 1:
            for cell in row.cells:
                for par in cell.paragraphs:
                    kn = OxmlElement('w:keepNext')
                    par._p.get_or_add_pPr().append(kn)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)
    return t

def image(name, caption='', max_w=6.4, max_h=4.6):
    path = CARDS / f'{name}.png'
    w, h = Image.open(path).size
    wi = max_w
    hi = wi * h / w
    if hi > max_h:
        hi = max_h; wi = hi * w / h
    par = doc.add_paragraph(); par.alignment = WD_ALIGN_PARAGRAPH.CENTER
    par.paragraph_format.space_before = Pt(4); par.paragraph_format.space_after = Pt(2)
    par.add_run().add_picture(str(path), width=Inches(wi))
    if caption:
        cp = doc.add_paragraph(); cp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        cp.paragraph_format.space_after = Pt(12)
        r = cp.add_run(caption); r.italic = True; r.font.size = Pt(9); r.font.color.rgb = GREY

def image_split(name, caption='', parts=2, max_w=6.4):
    """A very wide, thin card (filter bar, live strip) is unreadable at page
    width, so slice it horizontally and stack the slices."""
    path = CARDS / f'{name}.png'
    im = Image.open(path)
    w, h = im.size
    step = w // parts
    for i in range(parts):
        x0 = i * step
        x1 = w if i == parts - 1 else (i + 1) * step
        crop = im.crop((x0, 0, x1, h))
        tmp = Path('/tmp') / f'_{name}_{i}.png'
        crop.save(tmp)
        par = doc.add_paragraph(); par.alignment = WD_ALIGN_PARAGRAPH.CENTER
        par.paragraph_format.space_before = Pt(2)
        par.paragraph_format.space_after = Pt(2 if i < parts - 1 else 2)
        par.add_run().add_picture(str(tmp), width=Inches(max_w))
    if caption:
        cp = doc.add_paragraph(); cp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        cp.paragraph_format.space_after = Pt(12)
        r = cp.add_run(caption); r.italic = True; r.font.size = Pt(9); r.font.color.rgb = GREY

def pagebreak():
    doc.add_page_break()

def h1(t): doc.add_heading(t, 1)
def h2(t):
    doc.add_heading(t, 2)
def h3(t): doc.add_heading(t, 3)

# ─────────────────────────────────────────────── TITLE
tp = doc.add_paragraph(); tp.alignment = WD_ALIGN_PARAGRAPH.CENTER
tp.paragraph_format.space_before = Pt(90)
r = tp.add_run('Kazi Feed — OEE Dashboard'); r.bold = True; r.font.size = Pt(30); r.font.color.rgb = BLUE
sp = doc.add_paragraph(); sp.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = sp.add_run('A plain-English guide to every card on the screen'); r.font.size = Pt(14); r.font.color.rgb = GREY
sp2 = doc.add_paragraph(); sp2.alignment = WD_ALIGN_PARAGRAPH.CENTER
sp2.paragraph_format.space_before = Pt(6)
r = sp2.add_run('What each card shows · where the data comes from · how every number is calculated')
r.font.size = Pt(10.5); r.font.color.rgb = GREY
sp3 = doc.add_paragraph(); sp3.alignment = WD_ALIGN_PARAGRAPH.CENTER
sp3.paragraph_format.space_before = Pt(40)
r = sp3.add_run('Live data source: VSCADA_3 batching system (read-only)\nExamples in this guide use real production data from 13–19 August 2026')
r.font.size = Pt(10); r.font.color.rgb = GREY
pagebreak()

# ─────────────────────────────────────────────── INTRO
h1('Before we start: where all the data comes from')
p('The dashboard does not use any sample or made-up data. Every number on the screen is calculated from your own plant database, VSCADA_3, and it refreshes automatically while the plant runs.')
p('The batching system records only a few simple facts. Everything you see is built from these:')
table(
    ['What the SCADA records', 'What we build from it'],
    [
        ['**Every finished batch**, with the exact time it finished and which recipe it was',
         'Production counts, tonnes, SKU breakdown, cycle speed, and — from the gaps between batches — when the line was stopped'],
        ['**Every ingredient dose**: how many kg the recipe asked for, how many kg the scale actually weighed',
         'Tonnes produced and the Quality (dosing accuracy) figure'],
        ['**Every alarm**, with the time it happened and its message',
         'The reason label on each stop, the loss analysis and the Pareto chart'],
        ['**Current orders** (Demand table)', 'The live order progress on the top strip'],
    ])
note('**One important point to be clear about from the start.** The SCADA has no “machine stopped” signal, no reject/rework records and no operator reason entry. So downtime is worked out from the gaps between batches, and Quality is measured as weighing accuracy. This guide says clearly, on every card, which numbers are measured directly and which are calculated.')
p('Three settings are used throughout, all changeable in a settings file. Two of them were measured from 90 days of your own production history:')
bullets([
    '**Ideal cycle = 7 minutes per batch** — the best speed your mixer has actually demonstrated (the fastest 25% of real batches).',
    '**Stop threshold = 20 minutes** — a gap between batches longer than this counts as a stop. Normal batches finish every 7–12 minutes. (This one is a chosen operating rule, not a measured figure.)',
    '**Dosing tolerance = 0.3%** — a batch is “in tolerance” if its total weighing error stays inside this. 90% of your real batches already do.',
])
pagebreak()

# ─────────────────────────────────────────────── PART 1
h1('Part 1 — The Dashboard tab')
p('This is the day-to-day operating screen. It answers: how are we running right now, and what is stopping us?')
image('d00_full', 'The whole Dashboard tab (example: 19 August 2026)', max_h=8.2)
pagebreak()

# --- 1. Filters
h2('1. Filters')
image_split('d01_filters', 'The filter bar controls every card below it (shown in two halves so the text is readable)')
h3('What this card is')
p('The controls at the top. The **date range applies to every card on the page**. The Shift and SKU filters apply to some cards but not all — this is worth knowing so nothing is misread:')
table(['Filter', 'Cards it changes', 'Cards it does not change'],
      [['**Date range**', 'Every card', '—'],
       ['**Shift**', 'OEE card, hourly chart, SKU cards, production speed, time accounting. The timeline dims the hours outside the shift.',
        'Loss analysis, loss detail list (these always show the whole day)'],
       ['**SKU**', 'OEE card, hourly chart, time accounting', 'Timeline, SKU tables (they show all products by design), loss cards']])
bullets([
    '**Date range** — Today, Yesterday, Last 7 / 15 / 30 days, This month, This quarter, This year, or a custom range you pick.',
    '**Shift** — All shifts, or just Shift A, B or C.',
    '**SKU** — all products, or only the feeds you tick.',
    '**The grey chip on the right** shows the current settings being used (cycle 7m · stop >20m · tol 0.3%).',
    '**The bell icon** in the top corner shows the most recent alarms from the SCADA.',
])
note('**Shift times are currently an assumption:** A 06:00–14:00, B 14:00–22:00, C 22:00–06:00. Please confirm your real shift timings and we will set them exactly. Everything shift-related in this guide depends on them.')

# --- 2. Live strip
h2('2. Live production status')
image_split('d02_live', 'The live strip — always shows “right now”, whatever date range is selected (shown in two halves)')
h3('What this card is')
p('A single line that always describes the present moment, no matter which dates are selected below it.')
bullets([
    '**Mixer running / stopped** — worked out from the time since the last batch finished. If it is more than 20 minutes, the line counts as stopped.',
    '**Last batch** — which feed, at what time, and how long ago.',
    '**Today** — how many batches have been completed since midnight.',
    '**Order progress** — read live from the SCADA Demand table, e.g. 27 / 36 t means 27 tonnes done out of a 36 tonne order.',
    '**SCADA link** — green means we are connected to the plant server and the data is fresh. If the plant PC goes offline this warns you, and the historical cards keep working from the local copy.',
])
pagebreak()

# --- 3. OEE
h2('3. OEE — selected period')
image('d03_oee', 'Example: 19 August 2026, a full 24-hour day', max_h=5.0)
h3('What this card shows')
p('One big number (**OEE 65%**) and three bars that make it. OEE means: *out of the time we planned to produce, how much did we actually turn into good product?*')
p('The data comes from **one simple fact the SCADA records: every time a batch finishes, it writes a row with the time.** Everything below is calculated from those timestamps (plus the ingredient weights for Quality).')
h3('The three bars')
p('**1. Availability — 88.2% (“was the machine running?”)**')
p('We look at the gaps between batch finishes. Normally a batch finishes every ~7–12 minutes. If a gap is longer than 20 minutes, we call that a stop.')
bullets([
    'Total time in the day: **1,440 minutes** (24 hours)',
    'Time lost in stops: **170 minutes**',
    'So running time: 1,440 − 170 = **1,270 minutes**',
    'Availability = 1,270 ÷ 1,440 = **88.2%**',
])
p('**2. Performance — 73.8% (“was it running fast enough?”)**')
p('The best speed your mixer has actually shown is about **7 minutes per batch**. So if the line ran 1,270 minutes, it *should* have made a batch every 7 minutes.')
bullets([
    'Batches made: **134**',
    'Time those should have taken: 134 × 7 = **938 minutes**',
    'But the line was running for **1,270 minutes**',
    'Performance = 938 ÷ 1,270 = **73.8%**',
    '(Meaning: small slowdowns wasted about 332 minutes.)',
])
p('**3. Quality — 99.8% (“was the mixing accurate?”)**')
p('For every batch, the recipe says how many kg of each ingredient to put in, and the scale records what actually went in. We add up all the differences.')
bullets([
    'Target that day: **357,000 kg**',
    'Total error (over + under): **612 kg**',
    'Quality = 1 − (612 ÷ 357,000) = **99.8%**',
])
note('**Important to be honest about:** this is **dosing accuracy, not rejects**. Your SCADA does not record any rejected or reworked feed — every batch is saved as “Mixing Complete”. So we use weighing accuracy as the closest available measure of quality.')
h3('The final number')
formula('OEE  =  Availability × Performance × Quality  =  88.2% × 73.8% × 99.8%  =  65.0%')
p('That is why OEE is always lower than each individual bar — losing a little in three places multiplies together.')
p('**One more thing:** clicking any of the three bars changes the chart on the right to show that metric hour by hour. So if Availability looks low, click it and you can see exactly which hour caused it.')
pagebreak()

# --- 4. Hourly
h2('4. Availability by hour')
image('d04_hourly', 'The same metric as the OEE card, split hour by hour')
p('Here is the real hour-by-hour data behind that chart for 19 August:')
table(['Hour', 'Availability', 'Batches', 'Downtime'],
      [['00:00', '100%', '8', '0 min'],
       ['01:00', '100%', '8', '0 min'],
       ['02:00', '100%', '7', '0 min'],
       ['03:00', '77.4%', '4', '13.6 min'],
       ['05:00', '34.5%', '2', '39.3 min'],
       ['06:00', '47.2%', '3', '31.7 min'],
       ['17:00', '57.4%', '5', '25.6 min']])
h3('What this card is')
p('It is the **same number as the left card, but broken into hours** — so instead of “the day was 88.2%”, you can see *which hour* went wrong.')
p('The left card tells you **what**. This chart tells you **when**.')
h3('How each bar is calculated')
p('Exactly the same formula as before, just applied to one hour at a time:')
formula('Availability for one hour  =  running minutes ÷ 60 minutes')
p('Take 03:00 above:')
bullets(['The hour has 60 minutes', 'The line was stopped for 13.6 minutes',
         'Running = 60 − 13.6 = 46.4 minutes', '46.4 ÷ 60 = **77.4%**'])
p('And 00:00–02:00 had no gaps longer than 20 minutes, so those hours are **100%**. The 05:00 hour fell to 34.5% because the line was down for 39 of its 60 minutes.')
h3('The important feature: it is linked')
p('Click **Availability**, **Performance** or **Quality** on the left card, and this chart switches to show that metric by hour. The title changes too (“Availability by hour” → “Performance by hour”).')
p('That is the client’s own requirement from the drawing — *“dynamically linked to the horizontal percentage bar”*. So the manager sees 88.2% availability, clicks it, and immediately sees which hours are the problem.')
h3('Two small behaviours to know')
bullets([
    '**Bars change from hours to days automatically.** If you select more than 3 days (say “Last 30 days”), one bar = one day instead of one hour. Otherwise you would have 720 tiny bars.',
    '**A gap in the chart means no production data for that hour** — for example a shift filter is on and that hour is outside the shift, so nothing is drawn.',
])
pagebreak()

# --- 5. Timeline
h2('5. Shift timeline')
image('d05_timeline', 'The whole day drawn as one coloured bar')
p('Here is 19 August in full — the stops behind those red blocks:')
table(['Time', 'Colour', 'Minutes', 'What the SCADA saw'],
      [['03:32–03:46', 'red', '14', 'D02-1 HIGH LEVEL (8 alarms)'],
       ['05:20–06:01', 'red', '41', 'P05-2 HIGH LEVEL (58 alarms)'],
       ['06:21–06:35', 'red', '14', 'OIL SYSTEM - 2 WEIGHT NOT INCREASE'],
       ['06:42–06:58', 'red', '16', 'P05-1 HIGH LEVEL'],
       ['07:25–07:39', 'red', '14', 'Alarm code 1398'],
       ['08:04–08:20', 'red', '16', 'OIL DISCHARGE NOT OK'],
       ['16:50–17:25', 'red', '35', 'P05-1 HIGH LEVEL (48 alarms)'],
       ['21:47–22:06', 'red', '19', 'Alarm code 1398'],
       ['everything else', 'green', '1,270', '134 batches produced']])
p('**1,270 green + 170 red = 1,440 minutes = exactly 24 hours.** The whole day is accounted for, no time hidden.')
note('**Why a “14 minute stop” can come from a gap that is longer than 20 minutes.** When batches stop for a while, part of that time was still needed to mix the batch that eventually came out. So we charge only the *extra* time as downtime: **stop = gap − 7 minutes (one ideal cycle)**. Example from the table above: the 05:20 stop had a real gap of 48 minutes between batch completions; 7 minutes are credited as normal mixing, so **41 minutes** are charged as downtime. This is why the End column shows the moment the lost time ended, about 7 minutes before the next batch actually completed — and it is also why a 21-minute gap appears as a 14-minute stop.')
h3('What this card is')
p('The **whole day drawn as one bar**, left edge = start of the period, right edge = now (or end of the period). It is a picture of *when* the line ran and *when* it stopped.')
p('This is the card your client drew most carefully in their document — they specified the four colours themselves.')
h3('The four colours')
bullets([
    '**Green — running.** Batches are finishing at normal speed (a batch every ~7–12 minutes).',
    '**Red — stopped, and we know why.** A gap longer than 20 minutes, AND the SCADA recorded alarms during that gap. We show the alarm that fired most often — like “P05-1 HIGH LEVEL”.',
    '**Yellow — planned break.** Meal, prayer, scheduled maintenance. Right now this never appears because nobody has told us the break times yet. Once they are entered in the settings file, they turn yellow and stop being counted as machine faults.',
    '**Silver — stopped, but nobody knows why.** A gap over 20 minutes with *no alarm at all*. The machine just… did not produce. This is the client’s own wording: *“no reason (when the user doesn’t give input of the reason)”*.',
])
h3('How we decide green vs red')
p('We never get a “machine stopped” signal from the SCADA — it does not exist. So we read it from the batch clock:')
bullets([
    'Look at the time between one batch finishing and the next',
    'Gap under 20 minutes → normal working → **green**',
    'Gap over 20 minutes → line was stopped → charge (gap − 7 minutes) as downtime, then check the alarm table for that time window',
    'Alarms found → **red**, labelled with the alarm. No alarms → **silver**',
])
h3('Useful details')
bullets([
    '**Hover over any block** and it tells you the reason, the exact start–end time, the duration, and how many alarms fired.',
    '**A red bar at the far right edge is live** — that is a stop happening right now.',
    '**Silver is the reason the Input tab exists.** When a stop has no alarm, only the operator knows why. That is what they type in, and then the silver turns red or yellow with the real reason.',
])
note('One honest limitation worth telling the client: we know exactly *when* alarms happened, but the SCADA does not store how long each alarm lasted. So the duration of a stop is worked out from the batch gap (minus one ideal cycle, as explained above), and the alarm only supplies the *name*.')
pagebreak()

# --- 6. SKU table
h2('6. SKU-wise production')
image('d06_sku_table', 'Production broken down by feed recipe')
p('Here are the top five rows of the SKU table for 19 August. Ten recipes ran that day; the other five account for the remaining 28 batches and 71 tonnes:')
table(['SKU (recipe)', 'Batches', 'Tonnes', 'Good', 'Out-of-tol', 'Cycle'],
      [['IR Breeder-3 MOP (1516)', '25', '74.9', '25', '0', '11.5m'],
       ['IR Breeder-1 MOP (1512)', '22', '65.9', '22', '0', '7.2m'],
       ['IR Breeder-2 MOP (1514)', '21', '60.9', '21', '0', '11.9m'],
       ['HY-004.5 (B) Mash (1745)', '29', '57.9', '29', '0', '7.8m'],
       ['HY-005 (B) Mash (1750)', '8', '16.0', '6', '**2**', '7.3m']])
h3('What “SKU” means here')
p('Your SCADA does not have a “product” field — it has a **recipe name**. So one SKU = one feed recipe, exactly as written in the batching system: *IR Breeder-3 MOP (1516)*. The number in brackets is your own feed code.')
p('We automatically exclude “Plant Flushing” and “Test” recipes, because those are cleaning runs, not sellable production.')
h3('Each column, simply')
p('**Batches** — just a count. Every finished batch = one row in the SCADA. Count the rows for that recipe.')
p('**Tonnes** — the *actual* kilograms the scales weighed for those batches, added up and divided by 1000. Not the target — the real weight.')
p('**Good / Out-of-tolerance** — this is the interesting one. Look at these four real HY-005 batches from that day. Each batch has 29 separate ingredients, and the “total error” column adds up the mistake on **every ingredient**, whether it was over or under:')
table(['Batch target', 'Batch actually dosed', 'Total error across all 29 ingredients', 'Error %', 'Result'],
      [['2000 kg', '1993.74 kg', '6.28 kg', '0.314%', 'out of tolerance'],
       ['2000 kg', '1995.00 kg', '6.02 kg', '0.301%', 'out of tolerance'],
       ['2000 kg', '1994.18 kg', '5.84 kg', '0.292%', 'good'],
       ['2000 kg', '1994.48 kg', '5.78 kg', '0.289%', 'good']])
p('The line is drawn at **0.3%**. Batches under it are “good”, over it are “out of tolerance”. That is why HY-005 shows 6 good, 2 out.')
note('**Do not subtract the first two columns to get the third.** Row 2 looks like 2000 − 1995 = 5 kg, but the real error is 6.02 kg. That is because one ingredient may be over by 3 kg while another is under by 3 kg: the batch weight looks almost perfect, yet the recipe was not followed accurately. We add up the mistakes rather than letting them cancel out — that is what makes this a genuine accuracy measure.')
note('**Say this clearly to the client:** “out of tolerance” does **NOT** mean rejected feed. That feed was still produced and sold. It only means the mixing was slightly less accurate than the 0.3% target. Your SCADA has no reject records at all.')
p('**Cycle** — the middle (median) time it took the line to deliver one batch of that recipe.')
h3('The most useful insight in this table')
p('Look at the cycle column: **IR Breeder-1 takes 7.2 minutes, but IR Breeder-3 takes 11.5 minutes.** Same plant, same day.')
p('That is a 4-minute difference per batch — and it directly explains why some products score much lower on Performance than others. This is exactly the kind of thing the client can act on: *why does IR Breeder-3 take 60% longer?* Maybe more ingredients, more hand-adds, or waiting on a bin.')
p('Where the 0.3% figure came from: we measured 90 days of your real batches — 90% of them come in under 0.29%. So 0.3% is your plant’s own normal standard, not an invented number. It is adjustable in the settings file if you want it tighter.')
pagebreak()

# --- 7 & 8 SKU charts
h2('7. SKU comparison — accuracy & performance')
image('d07_sku_compare', 'Two bars per feed: pink = accuracy, blue = performance')
p('Two bars per feed, from 19 August:')
table(['SKU', 'Accuracy (pink)', 'Performance (blue)'],
      [['IR Breeder-1', '99.9%', '**97.7%**'],
       ['HY-004.5 Mash', '99.7%', '**90.3%**'],
       ['IR Breeder-3', '99.9%', '**60.9%**'],
       ['IR Breeder-2', '99.9%', '**58.8%**']])
p('**Accuracy** = the same weighing accuracy from the table (target kg vs actual kg for that recipe).')
p('**Performance** = 7 minutes ÷ that SKU’s actual cycle time. IR Breeder-3 took 11.5 minutes per batch, so 7 ÷ 11.5 = **60.9%**.')
p('**The story this chart tells at a glance:** all the pink bars are the same height (~99.8%) — your weighing is excellent and consistent across every product. But the blue bars are wildly different — some feeds move at nearly full speed, others at 60%. So the money is not in accuracy, it is in **why certain recipes run slowly**.')
note('*Why is Availability missing here?* Because availability belongs to the whole line, not to a product. When the mixer is broken, nothing is running — you cannot blame that on IR Breeder-3. So availability stays on the OEE card only. This is one small honest deviation from the client’s drawing.')

h2('8. Production speed — tonnes per hour')
image('d08_speed', 'One step line per feed, showing tonnes produced each hour')
p('One line per feed, showing how many tonnes of it came out each hour. On 19 August:')
table(['Hour', 'Total', 'Which feed'],
      [['06:00', '7.0 t', 'IR Breeder-2 only'],
       ['08:00', '15.0 t', 'mostly IR Breeder-3 (12 t)'],
       ['10:00', '14.0 t', 'IR Breeder-3 (9 t) + IR-002 (3 t) + others'],
       ['13:00', '12.0 t', 'IR Breeder-3 only']])
p('**How it is built:** take every batch finished in that hour, look up its actual weight from the dosing records, add them up per recipe.')
p('**Why it looks like steps** (flat, then jumps) rather than a smooth curve: it is an hourly total, not a live speed meter. The line holds flat across the hour, then steps to the next hour’s value. Your client’s drawing showed exactly this step shape.')
p('**A line disappearing** just means that feed was not being produced that hour — which is normal, the plant switches products through the day.')
p('**“Other” (grey)** — only the top 6 feeds get their own colour. Everything else is combined into one grey line, otherwise you would have 15 lines and read nothing.')
p('**What to look for:** the total height tells you the plant’s output rate. On 19 August it ran between 12 and 20 t/hour for most of the day (middle value 15 t/hour, peaking near 20 t). When it drops (like 06:00 at 7 t), compare it with the timeline card above — you will usually find a red stop in that hour.')
pagebreak()

# --- 9. Waterfall
h2('9. Time accounting')
image('d09_waterfall', 'Where all 24 hours of the day actually went')
p('The real waterfall for 19 August (full 24 hours):')
table(['Step', 'Time left', 'What was lost'],
      [['Total Time', '1,440 min', '— (24 hours)'],
       ['Planned Production Time', '1,440 min', '−0 min planned breaks'],
       ['Run Time', '1,270 min', '**−170 min** machine stops'],
       ['Net Run Time', '938 min', '**−332 min** slow cycles'],
       ['Fully Productive Time', '**936 min**', '−2 min dosing error']])
h3('What this card is')
p('It answers one question: **“we had 24 hours — where did they actually go?”**')
p('You start with the full day at the top, and each row below subtracts one type of loss. What survives at the bottom is the time that genuinely produced good feed.')
h3('The four losses, simply')
p('**1. Planned breaks (yellow) — 0 minutes.** Meal, prayer, scheduled maintenance. Zero right now because nobody has given us the break schedule yet. Once it is added to the settings file, this becomes a real number — and those minutes stop being blamed on the machine.')
p('**2. Machine stops (red) — 170 minutes.** The eight red blocks from the timeline card, added up. Line was stopped, alarms recorded.')
p('**3. Slow cycles (orange) — 332 minutes** ← the big one. The line was running, but slower than its best. That day made 134 batches. At the best speed (7 min each) that should take 938 minutes. But the line was actually running for 1,270 minutes. The difference — **332 minutes** — leaked away in small slowdowns.')
p('**4. Dosing error (pink) — 2 minutes.** The tiny weighing inaccuracy converted into time.')
h3('The trick that makes this card powerful')
formula('936 ÷ 1,440  =  65%  —  and that is exactly the OEE for that day')
p('So the waterfall is not a separate calculation — it is the *same* OEE number, shown as time instead of a percentage. A manager who does not like percentages can read it as: “we own 24 hours, we only really used 15 hours 36 minutes of them.”')
h3('The insight to show the client')
p('**Slow running (332 min) cost nearly twice as much as breakdowns (170 min).**')
p('Everyone in a plant notices breakdowns — the machine is loud and stopped. Nobody notices the line quietly running 3 minutes slow on every batch. This card proves the quiet loss is the bigger one.')
note('**One honest gap:** the client’s drawing had **six** rows — theirs included “Potential Production Time” minus *unavoidable loss* (holidays, weekends) at the top. We show five, because nobody has given us the factory calendar yet. If they tell us the holidays and non-working days, that row appears and the rest still works exactly the same.')
pagebreak()

# --- 10 & 11 Losses
h2('10. Loss analysis')
image('d10_losses', 'Losses ranked worst-first, with four ways to group them')
p('The real loss data for 19 August — and notice it adds up to **170 minutes**, exactly the downtime from the waterfall card:')
table(['Loss', 'Minutes', 'Stops', 'Alarms fired'],
      [['P05-1 HIGH LEVEL', '51.1', '2', '57'],
       ['P05-2 HIGH LEVEL', '41.0', '1', '58'],
       ['Alarm code 1398', '33.3', '2', '7'],
       ['OIL DISCHARGE NOT OK', '16.5', '1', '8'],
       ['OIL SYSTEM - 2 WEIGHT NOT INCREASE', '14.3', '1', '13'],
       ['D02-1 HIGH LEVEL', '13.6', '1', '8']])
h3('What this card is')
p('The waterfall said *“you lost 170 minutes to stops.”* This card answers **“lost to what?”** — ranked from worst to least, so the biggest problem is always the top bar.')
h3('The four buttons')
p('**All losses** — every individual alarm reason, as above.')
p('**Category** — groups similar faults together. This is where 19 August gets interesting:')
table(['Category', 'Minutes'],
      [['**High Level**', '**105.8**  ← 62% of all downtime'],
       ['Other', '33.3'], ['Discharge', '16.5'], ['Weighing', '14.3']])
p('**Equipment** — groups by machine instead: **General 64 min**, P05-1 51 min, P05-2 41 min, D02-1 14 min. “General” is the biggest bar here — it collects the alarms whose message contains no machine name (on this day, the oil-system faults and the unnamed code-1398 alarms).')
p('**Alarm counts** — switches from *minutes* to *how many times it fired*. Useful because a small alarm firing 58 times may annoy operators more than one long stop.')

h2('11. Breakdown — click any loss bar')
image('d11_breakdown', 'After clicking a loss bar: when during the day it happened')
p('Click “P05-1 HIGH LEVEL” and the right-hand chart shows **when** it happened:')
bullets(['06:00 → 15.7 min', '16:00 → 9.9 min', '17:00 → 25.6 min'])
p('So it is not random — it hits in the morning and again in the late afternoon. That pattern is what an engineer needs to fix it. This click-through is exactly what the client asked for in their drawing.')
h3('How the minutes are worked out')
p('Honest explanation, because it matters:')
bullets([
    'From the timeline we know each stop and how long it lasted (the gap between batches, minus one 7-minute ideal cycle).',
    'We look at which alarms fired during that stop.',
    'The alarm that fired **most often** gets the label, and the **whole stop duration** is assigned to it.',
])
note('**So these are estimated minutes, not measured minutes.** Your SCADA records when an alarm happened but never how long it lasted — we verified this: 42,000 rows of the same alarm all share one single reset time, and 84% were never acknowledged. So per-alarm duration is impossible. Assigning the stop’s length to its main alarm is the closest honest approach.')
h3('The finding to hand the client')
p('**“High Level” alarms caused 62% of that day’s downtime.**')
p('A high-level alarm means a bin is full and material cannot move on — that is usually a flow or scheduling issue downstream, not a broken machine. That is a cheap fix compared to buying equipment. This one line is probably the most valuable thing on the whole dashboard.')
p('Also worth asking your vendor IAEC: **what is “Alarm code 1398”?** It caused 33 minutes that day, and on its own it is **32% of every alarm row in the database** (together with code 1397 the two make up 40%) — yet it has no message text and no entry in the SCADA’s own alarm dictionary.')
pagebreak()

# --- 12. Loss table
h2('12. Loss detail list')
image('d12_loss_table', 'Every stop listed one by one, searchable and exportable')
p('The same stops as the charts above, but written out one row per stop. For 19 August there were 8 rows:')
table(['Code', 'Loss', 'Category', 'Equipment', 'Site reason', 'Start–End', 'Duration', 'Alarms'],
      [['1415', 'Availability Loss', 'High Level', 'P05-1', 'P05-1 HIGH LEVEL', '16:50–17:25', '35.5 min', '48'],
       ['1459', 'Availability Loss', 'Discharge', 'General', 'OIL DISCHARGE NOT OK', '08:04–08:20', '16.5 min', '8'],
       ['1398', 'Availability Loss', 'Other', 'General', 'Alarm code 1398', '21:47–22:06', '18.9 min', '4'],
       ['1415', 'Availability Loss', 'High Level', 'P05-1', 'P05-1 HIGH LEVEL', '06:42–06:58', '15.7 min', '9']])
h3('What this card is')
p('The charts show you the pattern. This table gives you the evidence, line by line — the format the client drew in their document, with the same columns.')
bullets([
    '**Code** — the SCADA’s own alarm code. This is what the client called the “preset reason code”.',
    '**Loss / Category / Equipment** — the classification, worked out automatically from the alarm text. Equipment is the machine tag at the start of the alarm message, or “General” when the message has no machine name.',
    '**Site reason** — the actual alarm message from the machine.',
    '**Start, End, Duration** — when the stop began and ended, and how long it lasted.',
    '**Alarms** — how many alarm events fired inside that stop.',
])
h3('What you can do with it')
bullets([
    '**Search** — type “P05” or “High Level” and it filters instantly.',
    '**Export CSV** — downloads every stop in the selected period (not just the visible page) so it can be opened in Excel and shared.',
    '**Pages** — 15 rows at a time, with Prev / Next.',
])
note('Stops with no alarm at all appear here as **“No reason recorded”** with no code. Those are the silver blocks on the timeline — and they are exactly what the new Input tab is designed to fill in.')
pagebreak()

# ─────────────────────────────────────────────── PART 2
h1('Part 2 — The Report tab')
p('The Dashboard answers “what is happening now?”. The Report answers **“how did we do over a period, and is it getting better or worse?”** It uses the same date filter at the top — pick a week, a month, a quarter, and everything recalculates.')
p('All the examples below use the real week of **13–19 August 2026**.')
image('r00_full', 'The whole Report tab (example: 13–19 August 2026)', max_h=8.2)
pagebreak()

h2('1. Period summary')
image('r01_summary', 'Four headline numbers for the whole selected period')
p('Four tiles that summarise the entire period in one line. For 13–19 August:')
table(['Tile', 'Value', 'What it means'],
      [['OEE', '**62.9%**', 'A 78.3% · P 80.4% · Q 99.8% — the same three-bar calculation as the dashboard, but across all 7 days'],
       ['Production', '**2,317 t**', 'from 907 batches — actual weighed kilograms, not target'],
       ['Downtime', '**1d 12h**', 'that is 36 hours 28 minutes, out of 10,080 planned minutes (7 × 24 hours)'],
       ['Batches in tolerance', '**803**', 'with 104 out of tolerance']])
p('This is the number to quote in a management meeting: *“last week the mixing line ran at 62.9% OEE and produced 2,317 tonnes.”*')

h2('2. OEE trend by day')
image('r02_trend', 'Four lines — OEE, Availability, Performance, Quality — one point per day')
p('This is where you see whether things are improving. The real week:')
table(['Date', 'OEE', 'Availability', 'Performance', 'Batches', 'Tonnes', 'Downtime'],
      [['13 Aug', '70.4%', '88.6%', '79.6%', '145', '367 t', '165 min'],
       ['14 Aug', '68.4%', '88.8%', '77.2%', '141', '366 t', '161 min'],
       ['**15 Aug**', '**21.3%**', '**25.7%**', '83.3%', '44', '108 t', '**1,070 min**'],
       ['16 Aug', '58.7%', '71.0%', '82.8%', '121', '309 t', '417 min'],
       ['17 Aug', '77.1%', '91.2%', '84.8%', '159', '404 t', '127 min'],
       ['18 Aug', '79.1%', '94.6%', '83.8%', '163', '405 t', '78 min'],
       ['19 Aug', '65.0%', '88.2%', '73.8%', '134', '356 t', '170 min']])
h3('What this card tells you')
p('**15 August collapsed to 21.3% OEE.** The chart makes it obvious — one deep valley. And you can see *why* immediately: the availability line crashed to 25.7%, meaning the line was stopped for 1,070 minutes — nearly 18 hours out of 24.')
p('Notice also that the **Quality line is almost perfectly flat at 99.8% every single day**. Your weighing accuracy never varies. All the movement in OEE comes from availability and performance — that is where every improvement will come from.')
p('**How to use it:** if a day looks bad here, note the date, go back to the Dashboard tab, select that date, and the timeline and loss cards will tell you exactly what happened.')
pagebreak()

h2('3. Daily production & downtime')
image('r03_daily', 'Blue = tonnes produced, red = downtime minutes, per day')
p('The same days, but as bars, so you can see the direct trade-off between downtime and output:')
bullets([
    '**18 August** — only 78 minutes of downtime, produced **405 tonnes** (the best day).',
    '**15 August** — 1,070 minutes of downtime, produced only **108 tonnes**.',
])
p('That is roughly **300 tonnes of feed lost in one day** because the line was stopped. This chart is the easiest way to show management what downtime actually costs, in a unit everyone understands — tonnes, not percentages.')

h2('4. Shift comparison')
image('r04_shifts', 'The same period split by shift')
p('The same week, split by shift:')
table(['Shift', 'OEE', 'Availability', 'Performance', 'Quality', 'Batches', 'Tonnes', 'Downtime'],
      [['Shift A (06–14)', '**54.9%**', '75.5%', '72.9%', '99.8%', '264', '700 t', '824 min'],
       ['Shift B (14–22)', '65.9%', '79.7%', '82.9%', '99.8%', '317', '802 t', '683 min'],
       ['Shift C (22–06)', '**67.8%**', '79.7%', '85.2%', '99.8%', '326', '815 t', '681 min']])
h3('What this card tells you')
p('**Shift A is running 13 points below Shift C** — 54.9% vs 67.8%. And it is losing on both sides: more downtime (824 vs 681 minutes) *and* slower running (72.9% vs 85.2% performance).')
p('Shift A also produced **115 tonnes less** than Shift C over the week. That is a management conversation, not an engineering one — is it a manning issue, a start-of-day routine, a handover problem?')
note('**Remember the shift times are still an assumption** (A 06:00–14:00, B 14:00–22:00, C 22:00–06:00). If your real shifts differ, these three rows will change. Please confirm them.')
pagebreak()

h2('5. Top losses — Pareto')
image('r05_pareto', 'Red bars = share of total downtime · blue line = running total')
p('A Pareto chart is the classic “what should we fix first?” tool. The red bars are each loss’s share of total downtime, biggest first. The blue line adds them up as you go across.')
table(['Loss reason', 'Minutes', 'Share', 'Running total'],
      [['C13-1 TWG LIMIT ERROR', '925', '42.3%', '42.3%'],
       ['Alarm code 1470', '503', '23.0%', '65.3%'],
       ['Alarm code 1398', '320', '14.6%', '**79.9%**'],
       ['P05-1 HIGH LEVEL', '96', '4.4%', '84.3%'],
       ['F10-5 HIGH LEVEL', '62', '2.8%', '87.1%'],
       ['A11-7 HIGH LEVEL', '53', '2.4%', '89.6%']])
h3('The single most important finding in this whole report')
p('Read the running-total column: **the top 3 reasons cause 79.9% of all downtime.** There were 14 different loss reasons that week, but three of them account for four-fifths of the lost time.')
p('This is the 80/20 rule appearing in your own plant data. It means the improvement plan is not a long list — it is three items:')
bullets([
    '**C13-1 TWG LIMIT ERROR — 925 minutes (over 15 hours in one week).** This is by far the biggest single cause. Worth an engineering investigation on its own.',
    '**Alarm code 1470 — 503 minutes.** No message text in the SCADA.',
    '**Alarm code 1398 — 320 minutes.** Also no message text.',
])
note('**Two of your top three losses have no description in the SCADA at all** — they only show as code numbers. Please ask the SCADA vendor (IAEC) what codes 1470 and 1398 mean. Together they cost over 13 hours in one week, and right now nobody can say what they are.')

h2('6. Trends by shift')
image('r06_shift_trends', 'Four small charts — one line per shift, one point per day')
p('Four mini charts side by side — OEE, Availability, Performance and Quality — each with one line per shift, one point per day.')
p('The shift comparison table above tells you the *average*. These charts tell you whether that average is the truth:')
bullets([
    'If a shift’s line sits **consistently below** the others every single day, it is a real, repeating problem — training, manning or method.',
    'If a shift only dips on **one day**, the weekly average is being dragged down by a single bad event, not by how that shift normally works.',
])
p('This distinction matters a lot before anyone is held responsible for a low number.')
pagebreak()

h2('7. Time accounting (whole period)')
image('r07_waterfall', 'The same waterfall as the dashboard, but for the entire period')
p('Exactly the same card as on the Dashboard, but covering all 7 days:')
table(['Step', 'Time left', 'What was lost'],
      [['Total Time', '10,080 min', '— (7 days × 24 h)'],
       ['Planned Production Time', '10,080 min', '−0 min planned breaks'],
       ['Run Time', '7,892 min', '**−2,188 min** machine stops (36.5 hours)'],
       ['Net Run Time', '6,349 min', '**−1,543 min** slow cycles (25.7 hours)'],
       ['Fully Productive Time', '**6,336 min**', '−13 min dosing error']])
formula('6,336 ÷ 10,080  =  62.9%  —  again exactly the period OEE')
p('Over a full week the two big losses are clear: **36.5 hours lost to stoppages** and **25.7 hours lost to slow running**. Together that is 62 hours — more than two and a half full days of production, in a single week.')

h2('8. SKU summary')
image('r08_sku', 'Every product made in the period, with its accuracy and speed')
p('Every feed produced in the period. The top rows for 13–19 August:')
table(['SKU', 'Batches', 'Tonnes', 'Good', 'Out-of-tol', 'Accuracy', 'Median cycle'],
      [['IR Breeder-3 MOP (1516)', '132', '393.5', '132', '0', '99.9%', '10.3m'],
       ['HY-004.5 (B) Mash (1745)', '168', '335.2', '165', '3', '99.8%', '7.6m'],
       ['IR Breeder-2 MOP (1514)', '115', '330.6', '115', '0', '99.9%', '7.4m'],
       ['IR Breeder-1 MOP (1512)', '100', '298.6', '100', '0', '99.9%', '8.2m'],
       ['**HY-005 (B) Mash (1750)**', '106', '211.4', '**66**', '**40**', '99.7%', '7.2m']])
h3('Two things to look at')
p('**1. Two Mash recipes have a real dosing problem.** **HY-004 (B) Mash is the worst — 53 of its 69 batches (77%) were outside tolerance**, followed by **HY-005 (B) Mash with 40 of 106 (38%)**. Between them these two recipes account for 93 of the period’s 104 out-of-tolerance batches; every other product was near-perfect. Both are worth checking: which ingredient is drifting, is a particular bin or scale involved, is there a hand-add that keeps overshooting?')
p('**2. IR Breeder-3 is where the biggest speed gain is.** Cycle times across the twelve recipes run from 6.6 to 11.4 minutes. IR Male Breeder is the slowest single product at 11.4 minutes, but it is a small volume. IR Breeder-3 takes 10.3 minutes *and* is the biggest product by tonnage (393 t, 132 batches) — so roughly 3 minutes lost on every one of those batches adds up to about 7 hours in the week. That makes it the single largest performance opportunity in this table.')
pagebreak()

# ─────────────────────────────────────────────── PART 3
h1('Part 3 — What the dashboard cannot show, and why')
p('These are limits of the data your SCADA records today — not limits of the dashboard. They are listed openly so nobody is misled by a number.')
table(['Not available', 'Why', 'What we do instead'],
      [['True good vs bad (reject) production',
        'Every batch in the SCADA is saved with status “Mixing Complete”. There is no failure, reject or rework state anywhere in the database.',
        'Quality is measured as **dosing accuracy** (target kg vs actual kg), and “good/out-of-tolerance” refers to weighing accuracy — clearly labelled everywhere.'],
       ['How long each alarm lasted',
        'The SCADA overwrites an alarm’s reset time across all its historical rows, and 84% of alarms were never acknowledged.',
        'Stop duration comes from the gap between batches; the alarm only supplies the reason name.'],
       ['Operator reasons and notes',
        'There is no reason-entry screen in the SCADA and no table to store one.',
        'Stops with no alarm are honestly shown as “No reason recorded” (silver). The new **Input tab** is a working preview of how operators would enter these.'],
       ['Planned breaks, holidays, shift times',
        'The SCADA has no calendar or shift definitions at all.',
        'They are entered in a settings file. Once you confirm them, planned breaks turn yellow and stop being counted as machine faults.'],
       ['Batch start times',
        'Only the completion time of each batch is recorded.',
        'All timing is measured completion-to-completion, which is consistent and reliable.'],
       ['Meaning of alarm codes 1397, 1398, 1470',
        'These codes have no message text and no entry in the SCADA’s own alarm dictionary, yet they are ~40% of all alarm rows.',
        'They appear as “Alarm code 1398”. **Please ask the vendor (IAEC) what they mean** — they are among your biggest losses.']])
h3('Two things we need from you')
p('These are the only two things stopping the dashboard from being 100% accurate to your plant:')
bullets([
    '**Confirm the shift timings.** Currently assumed as A 06:00–14:00, B 14:00–22:00, C 22:00–06:00.',
    '**Provide the planned break schedule** (meal, prayer, scheduled maintenance) and any non-working days. Without them, every break is currently counted as unplanned machine downtime, which makes availability look worse than it really is.',
])
note('There is also a third tab, **Input**, currently a working preview: operators pick a stop from the timeline and record why it happened, choosing from a suggestion list or typing their own reason. It is saved in the browser only for now. Once you approve the way it works, it will be connected to a proper database table and those reasons will replace the silver “no reason” blocks on the timeline.')

doc.save(str(OUT))
print('SAVED:', OUT)
