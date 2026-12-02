// Topics for the Updates tab: how stories and bills are matched to each one.
// A story matches a topic when its feed is about that topic, or when the topic's
// keywords appear in its headline or description. Bills match on their titles.

// Short words that must match whole ("war" not "warm", "India" not "Indiana").
const EXACT = new Set(
  ['tax', 'rail', 'oil', 'war', 'wars', 'space', 'ports?', 'grid', 'corn', 'chad', 'mali', 'india', 'meta', 'apple',
    'labor', 'court', 'trade', 'primary', 'rent', 'the fed', 'chips?', 'niger', 'jordan', 'peru', 'chile', 'oman',
    'strikes?', 'stocks', 'banks?', 'unions?'],
);

/**
 * Builds a matcher from a list of terms:
 *  - abbreviations in capitals (FDA, ICE, AI, EU) match exactly and case-sensitively;
 *  - words in EXACT match as whole words;
 *  - everything else matches as a word start ("immigra" -> immigration, immigrants).
 */
function words(...args) {
  const cs = typeof args[0] === 'object'; // words({ cs: true }, ...) = case-sensitive (place names)
  const list = cs ? args.slice(1) : args;
  const flags = cs ? '' : 'i';
  const acronyms = list.filter((w) => /^[A-Z0-9-]{2,6}$/.test(w));
  const exact = list.filter((w) => !acronyms.includes(w) && EXACT.has(w.toLowerCase()));
  const stems = list.filter((w) => !acronyms.includes(w) && !exact.includes(w));
  const res = [];
  if (acronyms.length) res.push(new RegExp(`\\b(${acronyms.join('|')})\\b`));
  if (exact.length) res.push(new RegExp(`\\b(${exact.join('|')})\\b`, flags));
  if (stems.length) res.push(new RegExp(`\\b(${stems.join('|')})`, flags));
  return { test: (s) => res.some((r) => r.test(s)) };
}

const places = (...list) => words({ cs: true }, ...list);

export const TOPICS = [
  // ---------- domestic policy ----------
  { key: 'healthcare', label: 'Healthcare', group: 'Policy', re: words('health', 'medicare', 'medicaid', 'hospital', 'drug pric', 'prescription', 'pharma', 'FDA', 'CDC', 'NIH', 'obamacare', 'affordable care act', 'vaccin', 'opioid', 'mental health', 'insurers?', 'nursing home', 'abortion') },
  { key: 'education', label: 'Education', group: 'Policy', re: words('education', 'schools?', 'student', 'college', 'universit', 'teachers?', 'K-12', 'Pell', 'campus', 'school board') },
  { key: 'transportation-housing', label: 'Transportation and housing', group: 'Policy', re: words('transportation', 'highway', 'railroad', 'rail', 'amtrak', 'airlines?', 'aviation', 'FAA', 'air traffic', 'transit', 'infrastructure', 'housing', 'mortgage', 'renters?', 'rent', 'HUD', 'homeless', 'homebuyer', 'Fannie Mae', 'Freddie Mac', 'trucking', 'ports?', 'bridges?', 'zoning') },
  { key: 'taxes-banking', label: 'Taxes and banking', group: 'Policy', re: words('tax', 'taxes', 'taxation', 'taxpayers?', 'Internal Revenue', 'IRS', 'banks?', 'banking', 'Federal Reserve', 'the Fed', 'interest rates?', 'crypto', 'stablecoin', 'SEC', 'FDIC', 'credit card', 'lending', 'lenders?', 'Wall Street', 'CFPB', 'deposit') },
  { key: 'agriculture', label: 'Agriculture', group: 'Policy', re: words('farm', 'agricultur', 'USDA', 'crops?', 'SNAP', 'food stamps?', 'livestock', 'dairy', 'ranch', 'fertilizer', 'food safety', 'soybean', 'corn', 'wheat', 'cattle', 'beef', 'poultry') },
  { key: 'trade', label: 'Trade', group: 'Policy', re: words('tariffs?', 'trade (deal|war|agreement|deficit|policy|talks|representative)', 'exports?', 'imports?', 'USTR', 'WTO', 'customs', 'USMCA', 'supply chains?', 'trade') },
  { key: 'armed-services', label: 'Armed services', group: 'Policy', re: words('Pentagon', 'defense department', 'department of defense', 'military', 'Army', 'Navy', 'Air Force', 'Marines?', 'Marine Corps', 'Space Force', 'NDAA', 'troops', 'warships?', 'missiles?', 'National Guard', 'service members?', 'servicemembers?', 'defense (budget|secretary|contractor|industry)', 'fighter jets?', 'submarines?') },
  { key: 'veterans', label: 'Veterans', group: 'Policy', re: words('veterans?', 'VA (hospital|benefits|health|secretary)', 'Veterans Affairs', 'GI Bill', 'military retirees?', 'TRICARE') },
  { key: 'small-business', label: 'Small business', group: 'Policy', re: words('small business', 'small-business', 'SBA', 'entrepreneur', 'startups?', 'main street', 'franchise') },
  { key: 'economy', label: 'Economy', group: 'Policy', re: words('econom', 'inflation', 'jobs report', 'unemployment', 'GDP', 'recession', 'consumer (prices|spending|confidence)', 'labor market', 'wages', 'stock market', 'stocks', 'retail sales', 'price index') },
  { key: 'technology', label: 'Technology', group: 'Policy', re: words('AI', 'artificial intelligence', 'tech (companies|industry|giants?)', 'big tech', 'semiconductors?', 'chips?', 'broadband', 'social media', 'TikTok', 'data privacy', 'privacy', 'algorithms?', '5G', 'quantum', 'Silicon Valley', 'OpenAI', 'Google', 'Microsoft', 'Nvidia') },
  { key: 'science', label: 'Science', group: 'Policy', re: words('science', 'scientists?', 'research', 'NASA', 'space', 'NSF', 'National Science Foundation', 'study finds', 'researchers', 'astronom', 'physics', 'genetic') },
  { key: 'energy-environment', label: 'Energy and environment', group: 'Policy', re: words('energy', 'oil', 'gas prices', 'natural gas', 'electricity', 'power grid', 'grid', 'renewable', 'solar', 'wind (power|farms?|energy)', 'nuclear (power|plant|energy)', 'EPA', 'climate', 'emissions', 'pollution', 'drilling', 'pipelines?', 'utilities', 'utility') },
  { key: 'immigration', label: 'Immigration and border', group: 'Policy', re: words('immigra', 'border', 'asylum', 'deport', 'migrants?', 'visas?', 'ICE', 'CBP', 'citizenship', 'refugees?', 'green card') },
  { key: 'homeland-cyber', label: 'Homeland security and cyber', group: 'Policy', re: words('homeland security', 'DHS', 'cyber', 'hack', 'ransomware', 'FEMA', 'disaster', 'terror', 'TSA', 'Secret Service', 'CISA', 'data breach', 'hurricane', 'wildfire') },
  { key: 'budget', label: 'Budget and appropriations', group: 'Policy', re: words('appropriations?', 'spending (bill|package|cuts?)', 'budget', 'government shutdown', 'shutdown (deal|fight|deadline|looms|ends)', 'debt (ceiling|limit)', 'deficit', 'CBO', 'continuing resolution', 'reconciliation', 'omnibus', 'rescission') },
  { key: 'labor', label: 'Labor and workforce', group: 'Policy', re: words('labor', 'unions?', 'workers', 'minimum wage', 'workforce', 'OSHA', 'on strike', 'strike (vote|deal|ends|looms)', 'walkout', 'NLRB', 'overtime', 'layoffs?', 'pensions?', 'apprentice') },
  { key: 'justice', label: 'Justice and courts', group: 'Policy', re: words('court', 'judges?', 'Supreme Court', 'DOJ', 'Justice Department', 'FBI', 'attorney general', 'prosecut', 'indict', 'crime', 'police', 'guns?', 'firearms?', 'lawsuit', 'sentenc', 'trial') },
  { key: 'elections-gov', label: 'Elections and government', group: 'Policy', re: words('elections?', 'ballots?', 'voting', 'voters', 'campaign (finance|trail|ads?|spending|donations?)', 'redistricting', 'primary', 'federal workers', 'federal workforce', 'civil service', 'OPM', 'ethics', 'lobby', 'inspector general', 'oversight') },

  // ---------- world ----------
  { key: 'conflicts', label: 'Conflicts', group: 'World', re: words('war', 'wars', 'ceasefire', 'cease-fire', 'airstrikes?', 'air strikes?', 'invasion', 'insurgen', 'militants?', 'rebels?', 'shelling', 'drone (strike|attack)s?', 'offensive', 'peace (talks|deal|plan)', 'hostages?', 'bombing', 'armed conflict', 'genocide', 'coup', 'frontline', 'front line', 'killed in', 'clashes') },
  { key: 'north-america', label: 'North America', group: 'Foreign affairs', re: places('Canada', 'Canadian', '(?<!New )Mexico', 'Mexican', 'Greenland', 'Ottawa') },
  { key: 'central-america-caribbean', label: 'Central America and Caribbean', group: 'Foreign affairs', re: places('Guatemala', 'Honduras', 'El Salvador', 'Salvadoran', 'Nicaragua', 'Costa Rica', 'Panama', 'Belize', 'Cuba', 'Cuban', 'Haiti', 'Haitian', 'Dominican Republic', 'Jamaica', 'Caribbean', 'Bahamas', 'Trinidad') },
  { key: 'south-america', label: 'South America', group: 'Foreign affairs', re: places('Brazil', 'Argentin', 'Chile', 'Colombia', 'Peru', 'Venezuela', 'Ecuador', 'Bolivia', 'Paraguay', 'Uruguay', 'Guyana', 'Suriname', 'South America', 'Latin America') },
  { key: 'western-europe', label: 'Western Europe', group: 'Foreign affairs', re: places('UK', 'United Kingdom', 'Britain', 'British', 'England', 'Scotland', 'Ireland', 'Irish', 'France', 'French', 'Germany', 'German', 'Italy', 'Italian', 'Spain', 'Spanish', 'Portugal', 'Netherlands', 'Dutch', 'Belgium', 'Switzerland', 'Swiss', 'Austria', 'Denmark', 'Danish', 'Norway', 'Sweden', 'Swedish', 'Finland', 'Iceland', 'EU', 'European Union', 'Brussels', 'NATO', 'Greece', 'Greek', 'Europe') },
  { key: 'eastern-europe', label: 'Eastern Europe', group: 'Foreign affairs', re: places('Russia', 'Kremlin', 'Moscow', 'Putin', 'Ukrain', 'Kyiv', 'Belarus', 'Poland', 'Polish', 'Hungary', 'Hungarian', 'Romania', 'Bulgaria', 'Czech', 'Slovakia', 'Moldova', 'Serbia', 'Kosovo', 'Bosnia', 'Croatia', 'Baltic', 'Estonia', 'Latvia', 'Lithuania', 'Armenia', 'Azerbaijan', 'Balkans', 'Albania', 'Macedonia', 'Montenegro', 'Slovenia') },
  { key: 'middle-east', label: 'Middle East', group: 'Foreign affairs', re: places('Israel', 'Gaza', 'Palestin', 'West Bank', 'Hamas', 'Hezbollah', 'Lebanon', 'Lebanese', 'Syria', 'Iran', 'Iraq', 'Saudi', 'Yemen', 'Houthi', 'Jordan', 'Egypt', 'UAE', 'Emirates', 'Qatar', 'Kuwait', 'Bahrain', 'Oman', 'Türkiye', 'Turkish', 'Ankara', 'Middle East', 'Tehran', 'Jerusalem') },
  { key: 'africa', label: 'Africa', group: 'Foreign affairs', re: places('Africa(?!n[- ]American)', 'Nigeria', 'Ethiopia', 'Kenya', 'Sudan', 'Somalia', 'Congo', 'DRC', 'Sahel', 'Mali', 'Niger', 'Burkina', 'Chad', 'Libya', 'Tunisia', 'Algeria', 'Morocco', 'Ghana', 'Senegal', 'Uganda', 'Rwanda', 'Tanzania', 'Zimbabwe', 'Mozambique', 'Angola', 'Cameroon', 'Eritrea') },
  { key: 'asia', label: 'Asia and the Pacific', group: 'Foreign affairs', re: places('China', 'Chinese', 'Beijing', 'Taiwan', 'Japan', 'Korea', 'Pyongyang', 'India', 'Pakistan', 'Afghanistan', 'Taliban', 'Bangladesh', 'Vietnam', 'Philippines', 'Indonesia', 'Malaysia', 'Thailand', 'Myanmar', 'Cambodia', 'Singapore', 'Australia', 'New Zealand', 'Indo-Pacific', 'South China Sea', 'Hong Kong', 'Kazakhstan', 'Uzbekistan', 'Mongolia', 'Sri Lanka', 'Nepal', 'Pacific Islands', 'Asia') },
];

const t = (...keys) => keys;

/** Headline feeds published by each outlet for syndication. `topics`: what the whole feed is about. */
export const FEEDS = [
  // Congress / politics (topics come from keywords)
  { source: 'The Hill', url: 'https://thehill.com/homenews/feed/', topics: t() },
  { source: 'Politico', url: 'https://rss.politico.com/congress.xml', topics: t() },
  { source: 'Roll Call', url: 'https://rollcall.com/feed/', topics: t() },
  { source: 'NPR', url: 'https://feeds.npr.org/1014/rss.xml', topics: t() },
  { source: 'Federal News Network', url: 'https://federalnewsnetwork.com/feed/', topics: t() },
  // Policy beats
  { source: 'The Hill', url: 'https://thehill.com/policy/healthcare/feed/', topics: t('healthcare') },
  { source: 'Politico', url: 'https://rss.politico.com/healthcare.xml', topics: t('healthcare') },
  { source: 'KFF Health News', url: 'https://kffhealthnews.org/feed/', topics: t('healthcare') },
  { source: 'Healthcare Dive', url: 'https://www.healthcaredive.com/feeds/news/', topics: t('healthcare') },
  { source: 'NPR', url: 'https://feeds.npr.org/1128/rss.xml', topics: t('healthcare') },
  { source: 'NPR', url: 'https://feeds.npr.org/1013/rss.xml', topics: t('education') },
  { source: 'K-12 Dive', url: 'https://www.k12dive.com/feeds/news/', topics: t('education') },
  { source: 'Higher Ed Dive', url: 'https://www.highereddive.com/feeds/news/', topics: t('education') },
  { source: 'The Hill', url: 'https://thehill.com/policy/transportation/feed/', topics: t('transportation-housing') },
  { source: 'FreightWaves', url: 'https://www.freightwaves.com/news/feed', topics: t('transportation-housing') },
  { source: 'HousingWire', url: 'https://www.housingwire.com/feed/', topics: t('transportation-housing') },
  { source: 'Banking Dive', url: 'https://www.bankingdive.com/feeds/news/', topics: t('taxes-banking') },
  { source: 'CNBC', url: 'https://www.cnbc.com/id/10000664/device/rss/rss.html', topics: t() },
  { source: 'Agri-Pulse', url: 'https://www.agri-pulse.com/rss/articles', topics: t('agriculture') },
  { source: 'Food Dive', url: 'https://www.fooddive.com/feeds/news/', topics: t() },
  { source: 'Supply Chain Dive', url: 'https://www.supplychaindive.com/feeds/news/', topics: t() },
  { source: 'The Hill', url: 'https://thehill.com/policy/defense/feed/', topics: t('armed-services') },
  { source: 'Politico', url: 'https://rss.politico.com/defense.xml', topics: t('armed-services') },
  { source: 'Defense News', url: 'https://www.defensenews.com/arc/outboundfeeds/rss/?outputType=xml', topics: t('armed-services') },
  { source: 'Military Times', url: 'https://www.militarytimes.com/arc/outboundfeeds/rss/?outputType=xml', topics: t('armed-services') },
  { source: 'Inc.', url: 'https://www.inc.com/rss/', topics: t() },
  { source: 'CNBC', url: 'https://www.cnbc.com/id/20910258/device/rss/rss.html', topics: t('economy') },
  { source: 'NPR', url: 'https://feeds.npr.org/1017/rss.xml', topics: t('economy') },
  { source: 'Politico', url: 'https://rss.politico.com/economy.xml', topics: t('economy') },
  { source: 'The Hill', url: 'https://thehill.com/policy/technology/feed/', topics: t('technology') },
  { source: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/tech-policy', topics: t('technology') },
  { source: 'The Verge', url: 'https://www.theverge.com/rss/policy/index.xml', topics: t('technology') },
  { source: 'NPR', url: 'https://feeds.npr.org/1019/rss.xml', topics: t('technology') },
  { source: 'Cybersecurity Dive', url: 'https://www.cybersecuritydive.com/feeds/news/', topics: t('homeland-cyber') },
  { source: 'Science', url: 'https://www.science.org/rss/news_current.xml', topics: t('science') },
  { source: 'NPR', url: 'https://feeds.npr.org/1007/rss.xml', topics: t('science') },
  { source: 'BBC', url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml', topics: t() },
  { source: 'The Hill', url: 'https://thehill.com/policy/energy-environment/feed/', topics: t('energy-environment') },
  { source: 'Utility Dive', url: 'https://www.utilitydive.com/feeds/news/', topics: t('energy-environment') },
  { source: 'HR Dive', url: 'https://www.hrdive.com/feeds/news/', topics: t('labor') },
  // World
  { source: 'The Hill', url: 'https://thehill.com/policy/international/feed/', topics: t() , world: true },
  { source: 'Foreign Policy', url: 'https://foreignpolicy.com/feed/', topics: t() , world: true },
  { source: 'Al Jazeera', url: 'https://www.aljazeera.com/xml/rss/all.xml', topics: t() , world: true },
  { source: 'NPR', url: 'https://feeds.npr.org/1004/rss.xml', topics: t() , world: true },
  { source: 'BBC', url: 'https://feeds.bbci.co.uk/news/world/us_and_canada/rss.xml', topics: t() , world: true },
  { source: 'BBC', url: 'https://feeds.bbci.co.uk/news/world/latin_america/rss.xml', topics: t() , world: true },
  { source: 'BBC', url: 'https://feeds.bbci.co.uk/news/world/europe/rss.xml', topics: t() , world: true },
  { source: 'BBC', url: 'https://feeds.bbci.co.uk/news/world/middle_east/rss.xml', topics: t('middle-east') , world: true },
  { source: 'BBC', url: 'https://feeds.bbci.co.uk/news/world/africa/rss.xml', topics: t('africa') , world: true },
  { source: 'BBC', url: 'https://feeds.bbci.co.uk/news/world/asia/rss.xml', topics: t('asia') , world: true },
  { source: 'BBC', url: 'https://feeds.bbci.co.uk/news/business/rss.xml', topics: t() },
  { source: 'BBC', url: 'https://feeds.bbci.co.uk/news/technology/rss.xml', topics: t('technology') },
];

/** Topics a story belongs to (headline counts fully; description only for named places and beats). */
export function topicsFor(story, feedTopics = [], worldFeed = false) {
  const keys = new Set(feedTopics);
  const head = story.title ?? '';
  const body = story.summary ?? '';
  for (const topic of TOPICS) {
    if (topic.re.test(head)) keys.add(topic.key);
    // Descriptions are noisier: only use them to place world-news stories in a region or conflict.
    else if (worldFeed && (topic.group === 'Foreign affairs' || topic.key === 'conflicts') && topic.re.test(body)) keys.add(topic.key);
  }
  return [...keys];
}

/** Topics a bill belongs to, from its title. */
export function billTopics(title) {
  return TOPICS.filter((topic) => topic.re.test(title)).map((topic) => topic.key);
}
