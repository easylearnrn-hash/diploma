import re

with open("index.html", "r") as f:
    html = f.read()

faq_to_insert = """
  <button type="button" class="faq-item" onclick="toggleFAQ(this)">
        <div class="faq-question">
          <div class="faq-q-icon">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
            </svg>
          </div>
          <h3>Does completing an ACNHS nursing program qualify graduates for registered nurse licensure in California?</h3>
          <div class="faq-toggle">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
          </div>
        </div>
        <div class="faq-answer">
          <div>
            <p>ACNHS is an Armenian educational institution and is <strong>not approved by the California Board of Registered Nursing (BRN)</strong>.</p>
            <p>The California BRN maintains specific educational requirements for internationally educated nurses, including requirements concerning instructional delivery, concurrent theoretical and clinical education, and supervised direct patient care.</p>
            <p>The California BRN has published restrictions concerning international distance and blended nursing education. Accordingly, ACNHS does not represent that its programs satisfy California's educational requirements or establish eligibility for the NCLEX-RN examination or professional licensure in California.</p>
            <p>Prospective students intending to pursue registered nurse licensure in California are strongly encouraged to consult the California BRN directly before enrolling.</p>
            <div class="faq-resources" onclick="event.stopPropagation()">
              <p class="faq-resources-title">Official Regulatory Resources</p>
              <ul>
                <li><a href="https://www.rn.ca.gov/" target="_blank" rel="noopener noreferrer">California Board of Registered Nursing<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a></li>
                <li><a href="https://www.rn.ca.gov/pdfs/education/edp-i-35.pdf" target="_blank" rel="noopener noreferrer">International Nursing Graduate Requirements<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a></li>
                <li><a href="https://www.rn.ca.gov/pdfs/education/unapproved.pdf" target="_blank" rel="noopener noreferrer">International Distance and Blended Education Notice<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a></li>
              </ul>
            </div>
          </div>
        </div>
  </button>
"""

# Find the end of the FAQ section or place it after the first 3 FAQs. Let's look for a good spot to insert.
target = "  <button type=\"button\" class=\"faq-item\" onclick=\"toggleFAQ(this)\">"
parts = html.split(target)

# We will put it right after the 2nd FAQ basically.
if len(parts) > 3:
    new_html = parts[0] + target + parts[1] + target + parts[2] + faq_to_insert + target + parts[3]
    for i in range(4, len(parts)):
        new_html += target + parts[i]
    with open("index.html", "w") as f:
        f.write(new_html)
    print("Inserted FAQ successfully.")
else:
    print("Could not find FAQ insertion point.")
