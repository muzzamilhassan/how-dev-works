// One topic → category rule for the thumbnail chip and the description hashtag.
// Whole words only (plurals and common endings allowed): a bare substring test put
// "How an OS Runs Programs" under MEMORY ("prog-RAM-s"), "cheap" under heap, "block" under lock.
// First match wins, so the order is the priority.
const RULES = [
  ['databases', /\b(databases?|sql|mysql|postgres(ql)?|nosql|quer(y|ies)|index(es|ing)?|indices|locks?|locking|transactions?)\b/i],
  ['javascript', /\b(javascript|js|v8|node(\.js)?|typescript|promises?|event loop)\b/i],
  ['devops', /\b(docker|kubernetes|containers?|devops|deploy(s|ed|ing|ments?)?|ci\/cd)\b/i],
  ['security', /\b(https|tls|ssl|ssh|encrypt(s|ed|ion)?|security|auth(entication|orization)?|oauth|crypto(graphy)?)\b/i],
  ['memory', /\b(memory|garbage|ram|heaps?)\b/i],
  ['networking', /\b(dns|http|networks?|networking|tcp|urls?|udp)\b/i],
];

export const CHIP = {
  databases: 'DATABASES', javascript: 'JAVASCRIPT', devops: 'DEVOPS',
  security: 'SECURITY', memory: 'MEMORY', networking: 'NETWORKING',
};
export const HASHTAG = {
  databases: '#Databases', javascript: '#JavaScript', devops: '#DevOps',
  security: '#Security', memory: '#Memory', networking: '#Networking',
};

/** the category key for a title (or title + tags), or null */
export function topicCategory(text) {
  const hit = RULES.find(([, re]) => re.test(String(text || '')));
  return hit ? hit[0] : null;
}
