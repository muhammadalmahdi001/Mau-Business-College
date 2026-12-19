// "Before you start" notes for each learning track: what the track is for, the few ideas that make
// the rest easier, and the mistake learners most often make. Short on purpose; the labs do the teaching.

const P = (why, ideas, watch) => ({ why, ideas, watch });

export const PRIMERS = {
  "networking-core": P(
    "Every other networking skill rests on addressing and forwarding. Learn to do the subnet arithmetic by hand and the tools stop feeling like magic.",
    [
      "An IPv4 address is 32 bits. The prefix length says how many of them name the network; the rest name hosts.",
      "Hosts talk directly only inside their own subnet. Anything else goes to the default gateway.",
      "Switches forward by MAC address inside a VLAN. Routers forward by IP address between networks.",
      "When several routes match a destination, the most specific (longest prefix) wins.",
    ],
    "Counting the network and broadcast addresses as usable hosts. A /24 has 256 addresses but 254 usable ones.",
  ),
  "networking-troubleshoot": P(
    "Fixing a network is mostly a method: observe, narrow down, test one change at a time, and write down what you did.",
    [
      "Work up or down the layers: cable and link first, then addressing, then routing, then names, then the application.",
      "If you can reach an IP address but not a name, the problem is name resolution, not connectivity.",
      "A baseline tells you what normal looks like. Without it every number is a guess.",
      "Availability multiplies in series and improves in parallel, which is why redundancy matters.",
    ],
    "Changing several things at once. If it starts working you will not know why, and you cannot undo what you cannot remember.",
  ),
  "security-fundamentals": P(
    "Security work is risk management: decide what matters, what could go wrong, and which controls are worth their cost.",
    [
      "Confidentiality, integrity and availability describe what you are protecting.",
      "Hashes fingerprint data. A good hash changes completely when the input changes by a single bit.",
      "Long, unpredictable passwords beat short complicated ones. A second factor beats both.",
      "Logs only help if someone reads them: look for patterns such as many failures from one source or one password across many accounts.",
    ],
    "Treating a control as the goal. A firewall that nobody monitors is a feeling of safety, not safety.",
  ),
  "security-applied": P(
    "Now apply the basics to real mechanisms: keys, certificates, tokens, scans and the money value of risk.",
    [
      "Public-key cryptography lets strangers verify signatures and agree secrets without meeting.",
      "A certificate is only as good as the chain to a root you trust, and it expires.",
      "Tokens such as JWTs are signed, not secret. Never put anything in one you would not show the user.",
      "Risk in money terms is the loss from one event multiplied by how often it happens each year.",
    ],
    "Rolling your own cryptography. Use vetted libraries and standard protocols; the labs show why in a safe place.",
  ),
  "software-core": P(
    "Professional developers spend more time reading, testing and merging code than writing new code. Build those habits first.",
    [
      'Tests turn "I think it works" into "I can show it works", and let you change code without fear.',
      "Small branches and clear commits make merges boring, which is what you want.",
      "An API is a contract: the same request should give the same kind of answer, with the right status code.",
      "Secrets in source control are leaked secrets. Rotate first, clean up second.",
    ],
    "Fixing a failing test by editing the test. Decide whether the code or the expectation is wrong before you touch either.",
  ),
  "software-data": P(
    "Data outlives code. Good table design and a feel for algorithm cost save more time than any clever trick.",
    [
      "Normalisation stores each fact once, so an update cannot leave two versions of the truth.",
      "An index speeds reads and slows writes. Add them for the queries you actually run.",
      "Big-O describes how cost grows with input size, which matters long before the data is large.",
      "Transactions are all-or-nothing; locks keep them from trampling each other, and sometimes from deadlocking.",
    ],
    "Optimising before measuring. Check the real query plan or operation count first.",
  ),
  "statistics-core": P(
    "Statistics is the habit of asking how sure you can be. The calculations are the easy part.",
    [
      "Describe before you test: look at the shape, centre and spread of the data.",
      "The median resists outliers; the mean does not. Pick the one that answers your question.",
      "A confidence interval says how precise an estimate is. A p-value says how surprising the data would be if nothing were going on.",
      "Correlation shows things move together. It does not say why.",
    ],
    "Reading a p-value as the probability that the hypothesis is true. It is not.",
  ),
  "statistics-advanced": P(
    "These methods answer harder questions: several groups, awkward data, time, risk of failure and how much data you need.",
    [
      "Check the assumptions first. If they fail, choose a rank-based or resampling method.",
      "Power is the chance of finding an effect that is really there; plan sample size before collecting data.",
      "Control charts separate ordinary variation from signals worth acting on.",
      "Many tests at once make false alarms likely, so adjust for them.",
    ],
    "Running every test until one is significant. Decide what you will test before looking at the data.",
  ),
  "ai-foundations": P(
    "Machine learning is statistics plus engineering discipline. Most failures come from the data and the evaluation, not the algorithm.",
    [
      "Keep a test set locked away until the end. Anything the model sees while training can leak into your score.",
      "Accuracy misleads when one class is rare. Use precision, recall and the confusion matrix.",
      "A model that is perfect on training data and poor on new data has memorised, not learned.",
      "Models decay. Watch live data for drift and compare results across groups of people for fairness.",
    ],
    "Cleaning or scaling the whole dataset before splitting it. Fit transformations on training data only.",
  ),
  "banking-operations": P(
    "Banking operations are careful bookkeeping with money-handling controls on top. The totals must always agree.",
    [
      "Every transaction has equal debits and credits, so the books balance.",
      "Cash is counted, compared with the system and any difference is explained, never hidden.",
      "Interest depends on the method: simple, flat and reducing-balance can give very different costs.",
      "Unusual patterns, such as deposits just under a reporting limit, must be escalated through the proper channel.",
    ],
    "Plugging a small till shortage from your own pocket. Report variances so the cause can be found.",
  ),
  "ict-support": P(
    "Support work is triage and prevention: fix what matters most first, and make sure the fix lasts.",
    [
      "Permissions give each person only what they need: owner, group and everyone else.",
      "Backups are only real if you have restored from them. Keep copies on different media and in different places.",
      "Prioritise tickets by impact and urgency, not by who shouted loudest.",
      "Patch by risk: critical flaws that are being exploited come first.",
    ],
    "Closing a ticket when the symptom disappears. Confirm with the user and note the cause.",
  ),
  "computer-science-core": P(
    "Understanding how a computer really works makes every language and tool easier to learn.",
    [
      "Everything is bits. The same pattern can be a number, a letter or an instruction depending on context.",
      "Logic gates build arithmetic; truth tables describe them; a few gates can build any circuit.",
      "The operating system shares the CPU, memory and disk between programs using scheduling and replacement rules.",
      "Error-correcting codes add a little redundancy so mistakes can be found and fixed.",
    ],
    "Doing binary arithmetic in your head and skipping the check. Convert back and verify.",
  ),
  "design-print": P(
    "Good design is communication that survives its medium, whether that is a phone screen or a printing press.",
    [
      "Screens use light (RGB); presses use ink (CMYK). Convert early and check the result.",
      "Contrast and type size decide whether people can read your work at all.",
      "Grids and a consistent type scale make pages feel organised without extra decoration.",
      "Print needs resolution, bleed and trim marks. Vector artwork scales; pixels do not.",
    ],
    "Sending web-resolution images to print. They look fine on screen and soft on paper.",
  ),
  "office-administration": P(
    "Administrative work is reliable follow-through: documents that are right, meetings that lead to action, claims that add up.",
    [
      "Merge documents from a clean data source and check a sample before sending all of them.",
      "Minutes record decisions and who will do what by when.",
      "Time zones and calendars hide clashes. Confirm the time in each person's location.",
      "Petty cash and claims must reconcile to receipts. Totals and words should agree.",
    ],
    "Sending a bulk mailing without a test copy. One wrong field is repeated hundreds of times.",
  ),
  "public-administration": P(
    "Public work is spending other people's money and delivering results, so process and records matter as much as outcomes.",
    [
      "Compare spending with the budget regularly and explain every large variance.",
      "Procurement method follows value and risk, and competition protects value for money.",
      "Map stakeholders by power and interest and plan how you will engage each group.",
      "The critical path is the longest chain of dependent tasks; delay it and the whole project slips.",
    ],
    "Choosing the cheapest bid without checking it can deliver. Value for money is not lowest price.",
  ),
  "records-management": P(
    "Records are the organisation's memory and its evidence. Managing them means people can find them, trust them and dispose of them properly.",
    [
      "A classification scheme gives every record a home and a retention rule.",
      "Metadata makes records findable and explains their context.",
      "Fixity checks (hashes) show a file has not changed since it was stored.",
      "Destruction needs authority and a record that it happened.",
    ],
    'Keeping everything "just in case". Over-retention is a legal and security risk as much as losing records is.',
  ),
  "insurance-operations": P(
    "Insurance is pooling risk. Operations turn that idea into premiums, underwriting decisions, claims and reserves that add up.",
    [
      "A premium is a base rate adjusted for the risk, plus loadings and minus discounts.",
      "Under-insurance reduces claims in proportion when an average clause applies.",
      "Claims are checked against cover, authority limits and fraud indicators before payment.",
      "Reserves estimate what claims will eventually cost, including ones not yet reported.",
    ],
    "Paying quickly without checking cover. Speed matters, but only after the claim is valid.",
  ),
  "attachment-readiness": P(
    "Your attachment is assessed on evidence. Good records now save you a scramble at the end.",
    [
      "Write logbook entries the same day, with specific tasks, tools and outcomes.",
      "Map what you have done to the competencies required and ask for chances to fill the gaps.",
      "Register evidence early; a hash proves it has not been altered since.",
      "Protect other people's data: redact names and numbers before sharing evidence.",
    ],
    'Vague entries such as "helped in the office". An assessor cannot credit what they cannot picture.',
  ),
  "finance-sales": P(
    "Business decisions need numbers that stand up: what a sale really earns, what credit really costs and when an experiment really worked.",
    [
      "Contribution margin shows what each unit adds towards fixed costs; break-even follows from it.",
      "Order enough stock to balance ordering cost against holding cost, plus a buffer for uncertainty.",
      "The real cost of credit includes every fee, not just the headline interest rate.",
      "A test result needs enough data and a sensible significance check before you act on it.",
    ],
    "Stopping an A/B test the moment one side looks ahead. Early gaps often disappear.",
  ),
};
