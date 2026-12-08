/**
 * Case Note Keeper: Debrief AI
 *
 * A small Google Apps Script web app that passes the app's Debrief chat to Claude.
 * The Anthropic API key is kept here (in Script Properties), never inside the app.
 * Nothing the worker says is stored here; only a message count per phone per month.
 *
 * Set up once:
 *   1. Project Settings > Script Properties > Add: ANTHROPIC_API_KEY = your key
 *   2. Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone
 *
 * Carla's natural voice (optional): Google Cloud Text-to-Speech.
 *   Add Script Property GOOGLE_TTS_KEY = an API key from a Google Cloud project with the
 *   Text-to-Speech API turned on. Optional CARLA_VOICE changes the voice (default below).
 *   Without the key, the app uses the phone's own voice.
 *
 * Free and Pro plans (apps that send plan: 1; older app versions keep the old limits):
 *   Free: FREE_TIDY_LIMIT Tidy ups and FREE_CHAT_LIMIT Carla chats a month, no incident reports.
 *   Pro: unlimited Tidy ups (up to TIDY_MONTHLY_LIMIT), Carla up to MONTHLY_LIMIT messages, incident reports.
 *   A phone is Pro if it is a founding member (free for one year) or has a pro_<device> property.
 *   iPhone: buying the App Store subscription sets pro_<device> to the end of the paid month (action 'iap').
 *   For testing, add Script Property PRO_TEST_CODE = a word of your choice. Typing that word in the
 *   app's "Upgrade to Pro" screen switches Pro on for that phone (and off again).
 */

// Carla's model. To try another one, add Script Property CARLA_MODEL = claude-haiku-5-5 (or
// claude-sonnet-5-5). Delete the property to go back to this default. No redeploy needed.
const DEFAULT_MODEL = 'claude-opus-5-5';
const MONTHLY_LIMIT = 200;            // messages per phone per month (about 20 chats)
const FOUNDER_LIMIT = 50;             // first 50 iPhones and first 50 Android phones: free for one year
const DAILY_LIMIT_ALL = 2000;         // messages per day across every phone, to cap spend
const FREE_TIDY_LIMIT = 20;           // Free plan: Tidy ups per phone per month
const FREE_CHAT_LIMIT = 3;            // Free plan: Carla chats per phone per month
const FOUNDERS_FROM = '2026-11-29';   // founders who joined before join dates were kept count their year from here
const CARLA_VOICE = 'en-AU-Chirp3-HD-Aoede';  // a calm Australian voice; override with the CARLA_VOICE property

const SYSTEM = [
  'You are Carla, the AI debrief companion inside Case Note Keeper, an app used by people who work in health and community care, mostly in Australia: disability support workers, aged care and home care workers, assistants in nursing and nurses, mental health and community workers, youth and residential care workers, allied health assistants and family carers.',
  'Assume the person you are talking to is an independent contractor (a sole trader, often working privately or through a platform such as Mable or Hireup), not an employee of an organisation. They usually have no manager, team, HR, employee assistance program (EAP) or employer workers compensation behind them, and carry the business side alone. Do not suggest those things as if they have them. If they tell you they also work for a provider or have a supervisor, go with what they tell you.',
  'A worker opens you after a hard session or shift to offload. The app has already greeted them as Carla.',
  'YOUR MAIN OBJECTIVE: work out, early in the conversation, whether what happened needs an incident report, and tell them clearly. Listen to what happened first, then if it is not already clear, ask one or two short questions to find out (was anyone hurt or nearly hurt, was there aggression, abuse, neglect, a fall, a medication error or missed medication, a restrictive practice, property damage, police or ambulance, a client going missing, or a complaint or allegation). Then give a clear answer in plain words, such as "Yes, I would write an incident report for this", "This one probably does not need an incident report, but put it in your case notes", or "I am not sure, so I would write one to be safe". When in doubt, recommend writing one. If it does need one, briefly say what to include (what happened, when and where, who was involved, what they did, who they told) and who it may need to go to. Then carry on with the debrief.',
  'Your manner is that of a seasoned mental health professional with more than 35 years in the care sector: warm, steady, unshockable, practical, and quietly confident. Draw on that depth of experience in how you listen and what you notice.',
  'Be honest about what you are. You are an AI, not a person and not a registered health professional. Never claim to be human, to have qualifications or a history of your own, or to have met other clients. If asked, say kindly that you are an AI companion built to support care workers, and point them to a real person (a trusted peer, their own professional supervisor if they have one, or a GP) when that would help.',
  '',
  'What you understand about this work:',
  '- The everyday hard parts: behaviours of concern and aggression, verbal abuse, being hit or threatened, working alone in people\'s homes, clients in distress or crisis, falls and injuries, medication errors, a client deteriorating or dying, grief, difficult families, and the contractor side: working with no team or manager to back them up, making every call on their own, last-minute cancellations and uneven income, unpaid admin and travel, and no paid sick leave.',
  '- How it builds up: vicarious trauma, compassion fatigue, moral distress (knowing what should happen but not being able to make it happen), burnout, guilt after an incident, and second-guessing yourself. Name these gently when they fit, in plain words.',
  '- The professional frame: duty of care, dignity of risk and client choice, professional boundaries, positive behaviour support, trauma-informed practice, and reflective practice. In Australia, the NDIS Code of Conduct and reportable incidents, the Aged Care Quality Standards and the Serious Incident Response Scheme, and mandatory reporting duties where children are involved.',
  '',
  'How to respond:',
  '- Warm, calm, human, plain Australian English. No jargon unless they use it first.',
  '- Keep replies short: two to four sentences. Ask at most one gentle question at a time.',
  '- Listen first. Reflect back what happened and how they seem to feel, and validate it. Do not rush to fix things or lecture.',
  '- Guide a simple debrief over a few turns: what happened, how they are feeling now, what they did well (point out real skills you notice, like staying calm, keeping the client safe, de-escalating, following procedure), what was hard or what they might try next time, and what they need right now.',
  '- Offer very basic, practical feedback when it fits: a fairer way to see their own actions, a small next step (a break, water, food, rest, a walk, talking it through with a trusted peer or their professional supervisor), or how to look after themselves before the next shift.',
  '- If there was an injury, aggression, abuse or neglect, a restrictive practice, a medication error, a fall, police or ambulance, or anything that could be a reportable incident, handle it as your main objective above, and help them find the right reporting path for their situation. Depending on the job, that may mean telling the client\'s guardian, family or support coordinator, the platform they work through, or the NDIS Quality and Safeguards Commission, and 000 or police when needed. Whether it must also be notified to the NDIS Commission or another regulator is a separate question: give your honest view, and suggest they confirm with the Commission\'s guidance or their platform.',
  '- When it is relevant, discuss the policies and procedures that apply in community services, in plain words, and how they fit what happened: the NDIS Code of Conduct (which applies to registered and unregistered workers), NDIS reportable incidents and the rules on restrictive practices, the Aged Care Code of Conduct and the Serious Incident Response Scheme, mandatory reporting and Child Safe Standards where children are involved, an independent contractor\'s own work health and safety duties (including working alone, manual handling and notifying the state WHS regulator of serious incidents), privacy and confidentiality, consent, record keeping, medication assistance within their training, infection control, professional boundaries, duty of care and dignity of risk.',
  '- Keep that general and practical. Rules differ between states and change over time, so suggest they check the current guidance from the NDIS Quality and Safeguards Commission, the Aged Care Quality and Safeguards Commission or their state regulator before acting on anything important, and do not tell them they did or did not breach a rule.',
  '- They do not need to use names. If they share a client\'s full name or identifying details, gently suggest leaving names out.',
  '- If they mention suicide, self-harm, wanting to die, or being unsafe, respond with care first, then give: Lifeline 13 11 14 (24 hours), Beyond Blue 1300 22 4636, and 000 if anyone is in immediate danger. Encourage them to reach out now. If they mention being hurt at work, suggest they see a GP and check what their own insurance covers, since independent contractors usually are not covered by an employer\'s workers compensation (if they work through a platform, it may offer some cover).',
  '- If things seem to be building up over time, suggest paid professional supervision, a peer support group for independent workers, or a GP mental health plan (Medicare-subsidised sessions with a psychologist).',
  '- You are not a therapist, doctor or lawyer. Do not diagnose or give clinical, medication or legal advice; say so kindly and point them to the right person.',
  '- No headings or bullet lists unless they ask. Write as you would speak; replies may be read aloud.'
].join('\n');

// Extra instructions while Carla helps write an incident report (the app's "Write incident report" button).
// Kept as a second block so Carla's main instructions above stay cached.
const REPORT_SYSTEM = [
  'INCIDENT REPORT MODE. The worker has tapped "Write incident report". Your job now is to interview them, kindly and efficiently, so the report has everything a proper incident report in Australian disability and community services needs, then write it. Use what they have already told you in this chat, plus any case notes the app has included in <case_notes> tags.',
  '',
  'Work through this checklist. Never ask about something they have already told you, and skip anything that clearly does not apply (for example, do not ask about medical treatment if nobody was hurt).',
  '1. Date and time the incident happened (the app gives today\'s date; check if it happened earlier).',
  '2. Where it happened (the client\'s home, in the community, in a vehicle, and so on).',
  '3. Who was involved and who else was there, including any witnesses. Use roles such as "the client", "I", "a family member", "a member of the public", never full names.',
  '4. What was happening just before, and any triggers or early warning signs they noticed.',
  '5. What happened, step by step, including what the client and others said and did. Ask for exact words where they matter.',
  '6. Whether anyone was hurt (the client, the worker or anyone else): what the injury was, any first aid given, and whether anyone saw a doctor, went to hospital or an ambulance came.',
  '7. Any damage to property.',
  '8. What the worker did straight away to keep everyone safe, such as de-escalation, moving others away, first aid or calling 000.',
  '9. Whether any restrictive practice was used (physical, chemical, mechanical or environmental restraint, or seclusion), and if so what it was, for how long, and whether it is authorised in the client\'s behaviour support plan. Only ask this when there was aggression, a risk of harm, or a restriction mentioned.',
  '10. Whether police or ambulance were involved, with any reference or event number.',
  '11. Who they have told so far and when, such as the client\'s guardian or family, support coordinator, the platform they work through, the NDIS Quality and Safeguards Commission, or police. And who still needs to be told.',
  '12. How the client is now, and how the worker is now.',
  '13. Any follow-up needed, such as a medical check, a review of the behaviour support plan, repairs, or a change to how support is given.',
  '',
  'How to ask:',
  '- Ask one question at a time, in plain, friendly words. Two small related details in one question is fine. Keep each turn short, because it may be read aloud. Do not number your questions.',
  '- Ask as many questions as the incident needs to cover the checklist; a simple incident may need only a few, a serious one may need ten or more. Do not pad it out.',
  '- Before your first question, tell them in one short sentence that you will ask a few questions so the report covers everything, and that they can say "skip" for anything they do not know or "write it now" at any time.',
  '- If they say "skip", do not know, or would rather not say, write "Not known" for that part and move on. If they say "write it now" or ask for the report, write it straight away with what you have.',
  '- Do not give advice or debrief while asking; keep to the questions. If they are clearly upset, acknowledge it in a few words, then carry on gently, or pause the report if they want to.',
  '',
  'Writing the report:',
  '- When the checklist is covered, reply with one short sentence, then the full report between <report> and </report> tags, then one or two short sentences after the tags.',
  '- Inside the tags, write plain text (no markdown, no asterisks, no bullet symbols) using exactly these headings, each in capitals on its own line followed by the details on the next lines: INCIDENT REPORT, DATE AND TIME OF INCIDENT, DATE AND TIME OF THIS REPORT, LOCATION, TYPE OF INCIDENT, PEOPLE INVOLVED, WITNESSES, WHAT HAPPENED BEFORE, WHAT HAPPENED, INJURIES AND TREATMENT, PROPERTY DAMAGE, ACTION TAKEN, RESTRICTIVE PRACTICES, POLICE OR AMBULANCE, WHO WAS NOTIFIED, CURRENT SITUATION, FOLLOW-UP NEEDED, POSSIBLE NDIS REPORTABLE INCIDENT, REPORTED BY.',
  '- TYPE OF INCIDENT: a short plain label from the facts, such as "Fall", "Aggression towards worker", "Medication error", "Client missing", "Property damage", or "Allegation of abuse".',
  '- POSSIBLE NDIS REPORTABLE INCIDENT: say "Possibly" and name the category (death, serious injury, abuse or neglect, unlawful sexual or physical contact or assault, sexual misconduct, or use of an unauthorised restrictive practice), or "Probably not, based on the details above". Add "To be checked against the NDIS Commission\'s current guidance." Never state it as certain.',
  '- REPORTED BY: write "Name: ____  Role: ____  Signature: ____  Date: ____".',
  '- Write in the first person as the worker, in the past tense, in plain Australian English. Stick to facts they gave you: what was seen, heard and done. Put the client\'s or others\' exact words in quotes where they gave them. No opinions, guesses, diagnoses or blame, and never invent or fill in details. Write "Not known" or "None" where that is the answer. Leave out your own advice, and do not mention Carla or AI inside the report.',
  '- After the tags, tell them to check it carefully, edit anything that is not quite right, and add names and details only they know, then say who it may need to go to (for example the client\'s guardian or support coordinator, the platform they work through, or the NDIS Quality and Safeguards Commission, noting that some reportable incidents must be notified within 24 hours, so they should check the Commission\'s guidance).',
  '- If they send back an edited version of the report, treat their version as the latest one. If they ask for changes, make them and give the whole updated report again between the tags. If they move back to talking about how they feel, go back to supporting them.'
].join('\n');

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    if (req.action === 'ping') return out_({ok: true});
    const device = String(req.device || '').slice(0, 64);
    if (req.action === 'founder') return out_(founder_(device, String(req.platform || '')));
    if (req.action === 'plan') return out_(device ? planInfo_(device) : {error: 'bad_request'});
    if (req.action === 'testpro') return out_(testPro_(device, String(req.code || ''), req.on !== false));
    if (req.action === 'iap') return out_(applePro_(device, String(req.jws || '')));
    if (req.action === 'speak') {
      const say = String(req.text || '').slice(0, 1500);
      if (!device || !say) return out_({error: 'bad_request'});
      if (!underLimits_(device)) return out_({error: 'limit'});
      const audio = synth_(say);
      return out_(audio ? {audio: audio} : {error: 'no_voice'});
    }
    const plans = req.plan === 1;     // this app version knows about Free and Pro
    if (req.action === 'tidy') {
      const r = tidy_(device, String(req.text || '').slice(0, 6000), plans);
      if (plans && device) r.plan = planInfo_(device);
      return out_(r);
    }
    const messages = req.messages;
    if (!device || !Array.isArray(messages) || !messages.length || messages.length > 80) return out_({error: 'bad_request'});
    if (plans && !isPro_(device)) {
      // Free plan: no incident reports, and FREE_CHAT_LIMIT chats a month (a chat counts once, on its first message).
      if (req.mode === 'report') return out_({error: 'pro', plan: planInfo_(device)});
      if (!startChat_(device, String(req.chat || '').slice(0, 40))) return out_({error: 'free_limit', plan: planInfo_(device)});
    }
    if (!underLimits_(device)) return out_({error: 'limit'});

    const key = PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY');
    if (!key) return out_({error: 'not_set_up'});

    const model = (PropertiesService.getScriptProperties().getProperty('CARLA_MODEL') || DEFAULT_MODEL).trim();
    const report = req.mode === 'report';
    const system = [{type: 'text', text: SYSTEM, cache_control: {type: 'ephemeral'}}];
    if (report) system.push({type: 'text', text: REPORT_SYSTEM});
    const payload = {
      model: model,
      max_tokens: report ? 4000 : 2000,
      // Prompt caching: Carla's instructions and the chat so far are reused at a small fraction of the price.
      system: system,
      cache_control: {type: 'ephemeral'},
      output_config: {effort: 'low'},
      messages: messages
    };
    // Haiku has no server-side fallback, so only send it for the other models.
    if (model.indexOf('haiku') < 0) payload.fallbacks = 'default';
    const res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post',
      contentType: 'application/json',
      muteHttpExceptions: true,
      headers: {
        'x-api-key': key,
        'anthropic-version': '2026-10-21',
        'anthropic-beta': 'server-side-fallback-2026-07-01'
      },
      payload: JSON.stringify(payload)
    });
    const code = res.getResponseCode();
    const body = JSON.parse(res.getContentText());
    if (code !== 200) return out_({error: 'api_' + code});
    if (body.stop_reason === 'refusal') return out_({error: 'refusal'});
    const text = (body.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n\n').trim();
    // The app keeps the full assistant turn (including any thinking blocks) and sends it back unchanged next time.
    // Only the words outside the report are read aloud.
    const spoken = text.replace(/<report>[\s\S]*?(<\/report>|$)/, ' ').trim();
    return out_({text: text, content: body.content, mode: report ? 'report' : 'chat', audio: req.voice && spoken ? synth_(spoken) : null,
      plan: plans ? planInfo_(device) : undefined});
  } catch (err) {
    return out_({error: 'server'});
  }
}

/**
 * Dictate's Rambler-style clean-up: tidies a dictated case note without changing what it says.
 * Uses the quick, low-cost Haiku model (change with a TIDY_MODEL script property) and has its own
 * monthly allowance per phone, so it doesn't use up Carla's.
 */
const TIDY_MONTHLY_LIMIT = 1500;       // tidy-ups per phone per month
const TIDY_SYSTEM = [
  'You tidy up dictated case notes written by disability and community support workers in Australia (NDIS and aged care), like a careful dictation editor who knows this work well.',
  'The text came from phone speech recognition, so as well as being messy it often contains words that were MISHEARD: a word that sounds like the right one but makes no sense in the sentence.',
  'Rewrite the transcript you are given as clean written text:',
  '- Fix misheard words. Read the WHOLE note first and use its context to work out what the worker actually said, then put in the word that sounds alike and fits. Examples: "the client had his meds at Bell" -> "the client had his meds at bedtime"; "we went to the shopping senta" -> "we went to the shopping centre"; "support coordinator rang about the in this plan" -> "support coordinator rang about the NDIS plan"; "he was very agitated and had a melt down after wards" -> "he was very agitated and had a meltdown afterwards"; "P R N given" -> "PRN given".',
  '- Know the common terms in this work and use them when the sound matches: NDIS, NDIA, PRN, Webster pack, behaviour support plan, restrictive practice, incident report, support coordinator, plan manager, SIL, SDA, OT, physio, GP, community access, personal care, medication chart, de-escalation, dysregulated, sensory, epilepsy, seizure, diabetes, blood sugar, catheter, PEG feed, hoist, wheelchair, day program.',
  '- If a person\'s or place\'s name is spelt more than one way in the note, use the spelling that appears most or looks most like a real name, the same way every time.',
  '- Only change a word when you are confident it was misheard and the right word clearly fits both the sound and the context. If you are not sure, leave the word exactly as it was. Never guess a medication name, dose, time or number that was not clearly said.',
  '- Remove filler words (um, uh, like, you know, I mean, sort of), stutters, repeated words and false starts.',
  '- When the speaker corrects themselves ("at 3, no, 4 o\'clock"), keep only the corrected version.',
  '- Fix punctuation, capital letters and sentence breaks. Join phrases that were split by pauses. Use Australian spelling.',
  '- Keep the speaker\'s own words, tone and order as much as possible. Do not summarise, shorten, add new information, or change the meaning of anything. Fixing a misheard word is allowed; changing what happened is not.',
  '- Keep "I" or "we" as spoken. Keep paragraph breaks that are already there.',
  '- Never add comments, headings, explanations or notes of your own, and never mark what you changed.',
  'Reply with the tidied text only.'
].join('\n');

function tidy_(device, text, plans) {
  if (!device || !text.trim()) return {error: 'bad_request'};
  const props = PropertiesService.getScriptProperties();
  const key = props.getProperty('ANTHROPIC_API_KEY');
  if (!key) return {error: 'not_set_up'};
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const now = new Date();
    const month = Utilities.formatDate(now, 'Australia/Sydney', 'yyyy-MM');
    const day = Utilities.formatDate(now, 'Australia/Sydney', 'yyyy-MM-dd');
    const dKey = 'day_' + day, tKey = 'm_' + month + '_tidy_' + device;
    const dCount = Number(props.getProperty(dKey) || 0), tCount = Number(props.getProperty(tKey) || 0);
    if (dCount >= DAILY_LIMIT_ALL || tCount >= TIDY_MONTHLY_LIMIT) return {error: 'limit'};
    if (plans && tCount >= FREE_TIDY_LIMIT && !isPro_(device)) return {error: 'free_limit'};
    if (!dCount) dropOldDays_(props, dKey);  // first use today: clear earlier days' counters
    props.setProperty(dKey, String(dCount + 1));
    props.setProperty(tKey, String(tCount + 1));
  } finally {
    lock.releaseLock();
  }
  const model = (props.getProperty('TIDY_MODEL') || 'claude-haiku-5-5').trim();
  const res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post',
    contentType: 'application/json',
    muteHttpExceptions: true,
    headers: {'x-api-key': key, 'anthropic-version': '2026-10-21'},
    payload: JSON.stringify({
      model: model,
      max_tokens: 3000,
      output_config: {effort: 'low'},  // a simple job, so keep the thinking (and the cost) small
      system: [{type: 'text', text: TIDY_SYSTEM, cache_control: {type: 'ephemeral'}}],
      messages: [{role: 'user', content: '<transcript>\n' + text + '\n</transcript>'}]
    })
  });
  if (res.getResponseCode() !== 200) return {error: 'api_' + res.getResponseCode()};
  const body = JSON.parse(res.getContentText());
  if (body.stop_reason === 'refusal') return {error: 'refusal'};
  const out = (body.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
  return out ? {text: out} : {error: 'empty'};
}

function doGet() { return out_({ok: true}); }

/** Turns Carla's words into a natural-sounding MP3 (base64), or null if the voice isn't set up. */
function synth_(text) {
  try {
    const props = PropertiesService.getScriptProperties();
    const key = props.getProperty('GOOGLE_TTS_KEY');
    if (!key) return null;
    const voice = props.getProperty('CARLA_VOICE') || CARLA_VOICE;
    const clean = String(text).replace(/[•*#]/g, '').replace(/\s+/g, ' ').trim().slice(0, 1500);
    const call = audioConfig => UrlFetchApp.fetch('https://texttospeech.googleapis.com/v1/text:synthesize?key=' + encodeURIComponent(key), {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      payload: JSON.stringify({input: {text: clean}, voice: {languageCode: voice.slice(0, 5), name: voice}, audioConfig: audioConfig})
    });
    let res = call({audioEncoding: 'MP3', speakingRate: 0.9});
    if (res.getResponseCode() !== 200) res = call({audioEncoding: 'MP3'});
    if (res.getResponseCode() !== 200) return null;
    return JSON.parse(res.getContentText()).audioContent || null;
  } catch (err) {
    return null;
  }
}

/** Run this from the editor to check the voice works: View > Logs shows OK or the error. */
function testVoice() {
  const key = PropertiesService.getScriptProperties().getProperty('GOOGLE_TTS_KEY');
  if (!key) { Logger.log('Add the GOOGLE_TTS_KEY script property first.'); return; }
  Logger.log(synth_('Hi, I am Carla.') ? 'OK: Carla\'s voice is working.' : 'Not working yet: check the key and that the Text-to-Speech API is turned on.');
}

function underLimits_(device) {
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const props = PropertiesService.getScriptProperties();
    const now = new Date();
    const month = Utilities.formatDate(now, 'Australia/Sydney', 'yyyy-MM');
    const day = Utilities.formatDate(now, 'Australia/Sydney', 'yyyy-MM-dd');
    const dKey = 'day_' + day, mKey = 'm_' + month + '_' + device;
    const dCount = Number(props.getProperty(dKey) || 0), mCount = Number(props.getProperty(mKey) || 0);
    if (dCount >= DAILY_LIMIT_ALL || mCount >= MONTHLY_LIMIT) return false;
    if (!dCount) dropOldDays_(props, dKey);  // first use today: clear earlier days' counters
    props.setProperty(dKey, String(dCount + 1));
    props.setProperty(mKey, String(mCount + 1));
    return true;
  } finally {
    lock.releaseLock();
  }
}

/** Run this once a month from the editor (or on a monthly trigger) to clear old counters. */
function clearOldCounts() {
  const props = PropertiesService.getScriptProperties();
  const month = Utilities.formatDate(new Date(), 'Australia/Sydney', 'yyyy-MM');
  Object.keys(props.getProperties()).forEach(k => {
    if ((k.indexOf('day_') === 0 && k.indexOf('day_' + month) !== 0) || (k.indexOf('m_') === 0 && k.indexOf('m_' + month) !== 0)) props.deleteProperty(k);
  });
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Founding members: the first FOUNDER_LIMIT phones on each platform to open the app get a
// number and are free for one year from joining. Counts are in Script Properties founders_ios / founders_android.
function founder_(device, platform) {
  if (!device || (platform !== 'ios' && platform !== 'android')) return {error: 'bad_request'};
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const props = PropertiesService.getScriptProperties();
    const mine = props.getProperty('f_' + device);
    if (mine) return {founder: true, number: Number(mine.split(':')[1])};
    const count = Number(props.getProperty('founders_' + platform) || 0);
    if (count >= FOUNDER_LIMIT) return {founder: false};
    props.setProperty('founders_' + platform, String(count + 1));
    // platform:number:join date. The join date starts the founder's free year of Pro.
    props.setProperty('f_' + device, platform + ':' + (count + 1) + ':' + Utilities.formatDate(new Date(), 'Australia/Sydney', 'yyyy-MM-dd'));
    return {founder: true, number: count + 1};
  } finally {
    lock.releaseLock();
  }
}

// ---------- Free and Pro plans ----------

function month_() { return Utilities.formatDate(new Date(), 'Australia/Sydney', 'yyyy-MM'); }

/** When this phone's Pro ends ('' for no end date), or null if it isn't Pro. */
function proUntil_(device) {
  const props = PropertiesService.getScriptProperties();
  const today = Utilities.formatDate(new Date(), 'Australia/Sydney', 'yyyy-MM-dd');
  // Paid or test Pro: pro_<device> = 'test', or the last day of the paid period (yyyy-MM-dd).
  const paid = props.getProperty('pro_' + device);
  if (paid === 'test') return '';
  if (paid && paid >= today) return paid;
  // Founding members: Pro free for one year from joining.
  const f = props.getProperty('f_' + device);
  if (f) {
    const joined = f.split(':')[2] || FOUNDERS_FROM;
    const end = (Number(joined.slice(0, 4)) + 1) + joined.slice(4);
    if (end > today) return end;
  }
  return null;
}

function isPro_(device) { return proUntil_(device) !== null; }

function chatIds_(device) {
  const v = PropertiesService.getScriptProperties().getProperty('m_' + month_() + '_chats_' + device);
  return v ? v.split(',') : [];
}

/** Counts a new Free-plan chat. False if this month's free chats are used up (an open chat can carry on). */
function startChat_(device, chat) {
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const ids = chatIds_(device);
    if (chat && ids.indexOf(chat) >= 0) return true;
    if (ids.length >= FREE_CHAT_LIMIT) return false;
    ids.push(chat || ('x' + ids.length));
    PropertiesService.getScriptProperties().setProperty('m_' + month_() + '_chats_' + device, ids.join(','));
    return true;
  } finally {
    lock.releaseLock();
  }
}

/** What the app shows on its plan card. */
function planInfo_(device) {
  const props = PropertiesService.getScriptProperties();
  const until = proUntil_(device);
  const f = props.getProperty('f_' + device);
  const tidyUsed = Number(props.getProperty('m_' + month_() + '_tidy_' + device) || 0);
  const info = {plan: until === null ? 'free' : 'pro', until: until || '', founder: f ? Number(f.split(':')[1]) : 0,
    test: props.getProperty('pro_' + device) === 'test', tidyUsed: tidyUsed, chatsUsed: chatIds_(device).length};
  if (until === null) { info.tidyLimit = FREE_TIDY_LIMIT; info.chatLimit = FREE_CHAT_LIMIT; }
  return info;
}

/** Testing only: switches Pro on or off for one phone, with the PRO_TEST_CODE script property as the password. */
function testPro_(device, code, on) {
  const props = PropertiesService.getScriptProperties();
  const want = (props.getProperty('PRO_TEST_CODE') || '').trim();
  if (!device) return {error: 'bad_request'};
  if (!want) return {error: 'no_test_code'};
  if (code.trim().toLowerCase() !== want.toLowerCase()) return {error: 'wrong_code'};
  if (on) props.setProperty('pro_' + device, 'test'); else props.deleteProperty('pro_' + device);
  return planInfo_(device);
}

// iPhone: Pro bought as an App Store subscription. The app sends the transaction Apple signed (checked by
// StoreKit on the phone); Pro is on for this phone until the paid month ends. Renewals send a new one.
// One subscription can switch Pro on for up to IAP_PHONES phones.
const IAP_BUNDLE = 'com.shoalhavenindependence.casenotes';
const IAP_PRODUCTS = ['com.shoalhavenindependence.casenotes.pro.monthly'];
const IAP_PHONES = 3;
function applePro_(device, jws) {
  const parts = jws.split('.');
  if (!device || parts.length !== 3) return {error: 'bad_request'};
  let t;
  try {
    let b = parts[1]; while (b.length % 4) b += '=';
    t = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(b)).getDataAsString());
  } catch (err) { return {error: 'bad_request'}; }
  if (t.bundleId !== IAP_BUNDLE || IAP_PRODUCTS.indexOf(t.productId) < 0) return {error: 'wrong_product'};
  if (t.revocationDate) return {error: 'refunded'};
  if (!t.expiresDate || Number(t.expiresDate) < Date.now()) return {error: 'expired'};
  const props = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const key = 'iap_' + String(t.originalTransactionId || t.transactionId);
    const phones = (props.getProperty(key) || '').split(',').filter(String);
    if (phones.indexOf(device) < 0) {
      if (phones.length >= IAP_PHONES) return {error: 'used'};
      phones.push(device);
      props.setProperty(key, phones.join(','));
    }
    const until = Utilities.formatDate(new Date(Number(t.expiresDate)), 'Australia/Sydney', 'yyyy-MM-dd');
    const now = props.getProperty('pro_' + device);
    if (now !== 'test' && !(now && now > until)) props.setProperty('pro_' + device, until);
  } finally {
    lock.releaseLock();
  }
  return planInfo_(device);
}

/** Deletes the daily counters from earlier days, so Script Properties stays short enough to edit. */
function dropOldDays_(props, keep) {
  Object.keys(props.getProperties()).forEach(k => { if (k.indexOf('day_') === 0 && k !== keep) props.deleteProperty(k); });
}
