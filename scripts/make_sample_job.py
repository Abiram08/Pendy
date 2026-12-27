"""Builds the made-up sample job post PDF used by the demo. The company and contacts are fictional.

Usage: uv run --no-project --with reportlab python scripts/make_sample_notice.py frontend/public/sample-job-post.pdf
"""

import sys

from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas

out = sys.argv[1] if len(sys.argv) > 1 else "sample-job-post.pdf"
c = canvas.Canvas(out, pagesize=A4)
w, h = A4
y = h - 25 * mm


def line(text, size=10.5, bold=False, gap=5.6, x=20 * mm):
    global y
    c.setFont("Helvetica-Bold" if bold else "Helvetica", size)
    c.drawString(x, y, text)
    y -= gap * mm


c.setFillColorRGB(0.12, 0.2, 0.45)
c.rect(0, h - 40 * mm, w, 40 * mm, fill=1, stroke=0)
c.setFillColorRGB(1, 1, 1)
c.setFont("Helvetica-Bold", 18)
c.drawString(20 * mm, h - 20 * mm, "NIMBUS LEDGER TECHNOLOGIES")
c.setFont("Helvetica", 10)
c.drawString(20 * mm, h - 27 * mm, "Campus Hiring 2027  |  fictional company, demo only")
c.setFillColorRGB(0, 0, 0)
y = h - 52 * mm

line("Software Development Engineer Intern, Summer 2027", 14, bold=True, gap=7)
line("Bengaluru (hybrid)  |  Stipend Rs. 40,000 per month  |  May to July 2027", gap=10)

line("About the role", 12, bold=True, gap=6.5)
line("Work with our payments team on backend services in Java or Python. You will write REST APIs,")
line("fix bugs and ship small features with a mentor.", gap=9)

line("Who can apply", 12, bold=True, gap=6.5)
for t in [
    "- B.E. / B.Tech in CSE, IT or ECE, graduating in 2027 or 2028",
    "- Minimum CGPA of 7.0 and no active backlogs",
    "- Must be available full time from May to July 2027",
]:
    line(t, x=24 * mm)
y -= 3 * mm

line("Skills we look for", 12, bold=True, gap=6.5)
for t in [
    "- Strong data structures and algorithms",
    "- Java or Python",
    "- SQL and REST APIs",
    "- Git",
    "- Good to have: Docker, React",
]:
    line(t, x=24 * mm)
y -= 3 * mm

line("How to apply", 12, bold=True, gap=6.5)
for t in [
    "Email your resume (PDF) and a short cover letter (under 250 words) to",
    "campus-hiring@nimbusledger.example",
    "Use the subject line: SDE Intern 2027 - <Your Name> - <College>",
]:
    line(t)
y -= 3 * mm
line("Last date to apply: 8 January 2027", 11, bold=True, gap=6)
line("Shortlisted students get an online coding test on 15 January 2027.")

c.setFont("Helvetica-Oblique", 8)
c.drawCentredString(w / 2, 12 * mm, "This is a made-up job post created for the Pendy demo. The company and contacts do not exist.")
c.save()
print("wrote", out)
