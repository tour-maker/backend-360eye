// Structured job description for a career role (same order as the company JD format).
// Everything optional; lists are arrays of short lines. A list line starting with "↳ " is a sub-point of the line above.
const str = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const BULLET = /^\s*([-*•●▪–]|\d+[.)])\s+/;
const SUB = /^(\s{2,}|\t+)\S|^\s*([○◦↳]|--|>)\s*/;
const list = (v, max = 300, n = 40) =>
  (Array.isArray(v) ? v : String(v || "").split(/\r?\n/))
    .map((x) => {
      const raw = String(x == null ? "" : x);
      const sub = SUB.test(raw);
      const text = str(raw.replace(/^\s*([○◦↳]|--|>)\s*/, "").replace(BULLET, ""), max);
      return text ? (sub ? `↳ ${text}` : text) : "";
    })
    .filter(Boolean)
    .slice(0, n);
export const TYPES = ["Full-time", "Part-time", "Internship", "Contract", "Freelance"];
export const cleanJd = (raw) => {
  const j = raw && typeof raw === "object" ? raw : {};
  return {
    experience: str(j.experience, 80),
    employmentType: TYPES.includes(j.employmentType) ? j.employmentType : "",
    salary: str(j.salary, 80),
    timing: str(j.timing, 80),
    location: str(j.location, 120),
    address: str(j.address, 300),
    contact: str(j.contact, 160), // old single line; new roles use phone + email
    phone: str(j.phone, 40),
    email: str(j.email, 120),
    requirements: list(j.requirements),
    skills: list(Array.isArray(j.skills) ? j.skills : String(j.skills || "").split(/[,\n]/), 60, 40).map((s) => s.replace(/^↳ /, "")),
    qualifications: list(j.qualifications),
    responsibilities: list(j.responsibilities),
    perks: list(j.perks),
  };
};
