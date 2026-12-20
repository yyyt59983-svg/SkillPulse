"""Builds the sample resume PDF used by the seed script.

Run from the backend folder: python seed_assets/build_sample_resume.py
Requires PyMuPDF only for asset generation; the API reads the PDF with pypdf.
"""

from pathlib import Path

import fitz

OUTPUT = Path(__file__).resolve().parent / "sample_resume.pdf"

LINES = [
    ("AARAV MEHTA", 20, True),
    ("Full-Stack Developer | Data & Cloud Enthusiast", 11, True),
    ("Bengaluru, India  |  aarav@skillpulse.dev  |  +91 98765 43210", 9, False),
    ("github.com/aaravmehta  |  aaravmehta.dev", 9, False),
    ("", 6, False),
    ("SUMMARY", 11, True),
    ("Computer Science senior who builds reliable web products and turns data into clear decisions.", 9, False),
    ("Comfortable across the stack: Python and SQL for data, React and TypeScript for interfaces,", 9, False),
    ("FastAPI for APIs, and AWS with Docker for delivery.", 9, False),
    ("", 6, False),
    ("TECHNICAL SKILLS", 11, True),
    ("Languages: Python, JavaScript, TypeScript, SQL", 9, False),
    ("Data: PostgreSQL, Excel, Power BI, Pandas", 9, False),
    ("Web: React, Next.js, Node.js, Express, FastAPI, REST APIs, HTML, CSS, Tailwind CSS", 9, False),
    ("Cloud & Tools: AWS, Docker, Linux, Git, GitHub Actions, CI/CD", 9, False),
    ("AI/ML: Machine Learning, Scikit-learn, NLP", 9, False),
    ("", 6, False),
    ("EXPERIENCE", 11, True),
    ("Data Analytics Intern - Northstar Retail (May 2025 to Jul 2025)", 10, True),
    ("Built SQL reports in PostgreSQL for weekly sales reviews and cleaned messy order data with Pandas.", 9, False),
    ("Created Power BI views that helped category managers track stock turnover.", 9, False),
    ("", 6, False),
    ("Web Development Intern - Kite Labs (Dec 2024 to Feb 2025)", 10, True),
    ("Shipped reusable React and TypeScript components for a customer support portal.", 9, False),
    ("Added REST API endpoints in FastAPI and automated checks in GitHub Actions.", 9, False),
    ("", 6, False),
    ("PROJECTS", 11, True),
    ("Campus Insights Hub - PostgreSQL, SQL, Python, Power BI", 10, True),
    ("Designed a normalized schema, wrote analytical SQL queries and published a placement trends report.", 9, False),
    ("SkillSwap - React, Node.js, Express, Docker", 10, True),
    ("Built a peer learning marketplace with profiles, search and a containerized local setup.", 9, False),
    ("", 6, False),
    ("EDUCATION", 11, True),
    ("Vellore Institute of Technology - B.Tech in Computer Science (2022 to 2026)", 10, True),
    ("CGPA: 8.7 / 10  |  Coursework: Machine Learning, Statistics, DBMS, Operating Systems", 9, False),
    ("", 6, False),
    ("ADDITIONAL", 11, True),
    ("Google Data Analytics Professional Certificate (2026)", 9, False),
    ("AWS Certified Cloud Practitioner - exam scheduled", 9, False),
    ("Communication: volunteer coding mentor; I present project demos to 60+ students.", 9, False),
]


def main() -> None:
    document = fitz.open()
    page = document.new_page(width=595, height=842)
    y = 46
    for text, size, bold in LINES:
        if text:
            font = "hebo" if bold else "helv"
            page.insert_text((46, y), text, fontsize=size, fontname=font, color=(0.08, 0.08, 0.14))
        y += size + 5 if text else size + 6
    document.save(str(OUTPUT))
    document.close()
    print(f"Wrote {OUTPUT}")


if __name__ == "__main__":
    main()
