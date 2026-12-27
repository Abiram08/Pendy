"""Builds the made-up sample notice used by the demo. Every name, number and place here is fictional."""

import sys

from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas

out = sys.argv[1] if len(sys.argv) > 1 else "sample-scholarship-notice.pdf"
c = canvas.Canvas(out, pagesize=A4)
w, h = A4
y = h - 25 * mm


def line(text, size=10.5, bold=False, gap=5.4, x=20 * mm):
    global y
    c.setFont("Helvetica-Bold" if bold else "Helvetica", size)
    c.drawString(x, y, text)
    y -= gap * mm


c.setFont("Helvetica-Bold", 15)
c.drawCentredString(w / 2, y, "KAVERI LEARNING TRUST")
y -= 6 * mm
c.setFont("Helvetica", 9.5)
c.drawCentredString(w / 2, y, "12, Lake View Road, Thiruvalur Nagar, Coimbatore 641 099  |  (fictional organisation, demo only)")
y -= 4 * mm
c.line(20 * mm, y, w - 20 * mm, y)
y -= 9 * mm

line("Ref: KLT/SCH/2026/118", bold=True, gap=5)
line("Date: 15 December 2026", gap=9)
line("NOTICE: BRIGHT FUTURES MERIT SCHOLARSHIP 2026-27", 12.5, bold=True, gap=8)

for t in [
    "Applications are invited from students of Tamil Nadu studying in the first or second year of an",
    "undergraduate degree (B.A., B.Sc., B.Com., B.E. or B.Tech.) for the Bright Futures Merit Scholarship.",
    "",
    "Scholarship amount: Rs. 25,000 per year (tuition) plus a one-time book grant of Rs. 5,000.",
    "Number of awards: 150",
]:
    line(t, gap=5.4 if t else 3)

y -= 3 * mm
line("Eligibility", bold=True, gap=6)
for t in [
    "1. Minimum 75% marks in Class 12 board examinations.",
    "2. Annual family income below Rs. 3,00,000 from all sources.",
    "3. Currently enrolled in a recognised college in Tamil Nadu.",
]:
    line(t, x=24 * mm)

y -= 3 * mm
line("How to apply", bold=True, gap=6)
for t in [
    "Send a signed application letter addressed to The Secretary, Kaveri Learning Trust, stating:",
    "   - full name, date of birth and college register number",
    "   - course, year of study and name of the college",
    "   - Class 12 percentage and annual family income",
    "   - a short reason (3 to 5 lines) why you need the scholarship",
    "   - bank account holder name, account number and IFSC code",
]:
    line(t, x=24 * mm)

y -= 3 * mm
line("Attach the following documents", bold=True, gap=6)
for t in [
    "a) Class 12 mark sheet (self-attested copy)",
    "b) Income certificate issued by the Tahsildar",
    "c) Bonafide certificate from your college",
    "d) Copy of the first page of your bank passbook",
]:
    line(t, x=24 * mm)

y -= 3 * mm
line("Important dates", bold=True, gap=6)
for t in [
    "Last date to apply: 5 January 2027",
    "Shortlist published: 20 January 2027",
    "Interviews (online): 27 to 29 January 2027",
]:
    line(t, x=24 * mm)

y -= 4 * mm
for t in [
    "Applications may be sent by email to scholarships@kaveri-trust.example or by post. Late or",
    "incomplete applications will not be considered. There is no application fee.",
]:
    line(t)

y -= 10 * mm
line("Sd/-", gap=5)
line("R. Meenakshi", bold=True, gap=5)
line("Secretary, Kaveri Learning Trust", gap=5)
c.setFont("Helvetica-Oblique", 8)
c.drawCentredString(w / 2, 12 * mm, "This is a made-up notice created for the Pendy demo. The organisation, people and contact details do not exist.")
c.save()
print("wrote", out)
