// Made-up demo data. The person, college, company and contacts do not exist.

export const SAMPLE_RESUME = `ARJUN KUMAR S
arjun.kumar@example.com | +91 90000 00000 | github.com/arjun-example | Coimbatore, Tamil Nadu

EDUCATION
B.Tech, Information Technology, Sri Vaigai College of Engineering (fictional), Coimbatore
2023 - 2027 | CGPA: 7.8 / 10 (till 5th semester) | No standing arrears
Class 12 (State Board), 2023: 91%

SKILLS
Languages: Python, Java (basics), JavaScript, SQL
Web: React, HTML, CSS, Flask
Tools: Git, GitHub, VS Code, Postman
Coursework: Data Structures, DBMS, Operating Systems, Computer Networks

PROJECTS
Campus Canteen Pre-order (React, Flask, SQLite)
- Students order food before the break; 300+ orders in a 2-week trial in our hostel.
- Built REST endpoints in Flask and a React front end.

Expense Splitter (Python, SQLite)
- CLI app that splits shared bills between roommates and tracks who owes whom.

ACHIEVEMENTS
- Solved 180+ problems on coding practice sites (mostly arrays, strings, hashing).
- Finalist, intra-college hackathon 2025.
`

export const SAMPLE_ROLE = 'Software Development Engineer Intern'

export const SAMPLE_WEAK = ['Graphs', 'Dynamic programming', 'System design basics']

/** A made-up placement cell notice. Its dates are counted from today, so the demo always has a live countdown. */
export function sampleNotice(now = new Date()): string {
  const day = (n: number) => {
    const d = new Date(now)
    d.setDate(d.getDate() + n)
    return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  }
  return `TRAINING AND PLACEMENT CELL, SRI VAIGAI COLLEGE OF ENGINEERING (fictional, demo only)
Campus drive: NIMBUS LEDGER TECHNOLOGIES (fictional company)

Role: Software Development Engineer Intern, Summer 2027, Bengaluru (hybrid)
Stipend: Rs. 40,000 per month

Eligibility
- B.E. / B.Tech CSE, IT and ECE, 2027 batch
- Minimum 7.0 CGPA, no standing arrears

Skills they look for: data structures and algorithms, Java or Python, SQL, Git

How to apply
Email your resume (PDF) with a short cover note (under 200 words) to campus-hiring@nimbusledger.example
Subject line: SDE Intern 2027 - <Your Name> - <Department>
Last date to apply: ${day(4)}

Selection process
1. Online test on ${day(8)}: aptitude (30 min), two coding questions (60 min)
2. Technical interview on ${day(10)}: DSA, DBMS and your projects
3. HR interview on the same day

Students who apply must attend all rounds. Contact the placement office for doubts.`
}
