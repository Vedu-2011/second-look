/**
 * What /privacy says. Written from the code: change it (and the date) whenever Second Look starts collecting, sending
 * or keeping something new. privacy-words.test.ts checks the claims a test can check.
 */
export const PRIVACY_UPDATED = "December 31, 2026";
/** Public, and already where the project lives. */
export const PRIVACY_CONTACT = "https://github.com/Vedu-2011/second-look/issues";

export const PRIVACY_LEAD =
  "Second Look has no accounts, ads, cookies or visitor-tracking tools. It does send your photos to an AI company to be read, and it keeps each photo check's result for 7 days. Here is all of it.";

export const PRIVACY_SECTIONS: readonly { id: string; title: string; points: readonly string[] }[] = [
  { id: "photos", title: "When you check a photo", points: [
    "Your label photo and pill photo go through this site's server to Anthropic, the company that makes the Claude AI. The AI reads the words on the label and what the pill looks like.",
    "On “Check my pills”, the label photo is sent as soon as you pick it. On “Check one pill”, nothing is sent until you start the check. After that check, the medicine's name and what matched can go to Anthropic once more, to write the short explanation.",
    "The whole label photo and the whole pill photo go, so anything else in them goes too, like a name, address or prescription number. The AI is told not to repeat the patient's name, and I don't ask it for an address or prescription number. To keep those private, cover them before you take the photo.",
    "I don't save your photos. Hidden details in the photo file, like where it was taken, are removed before it goes to Anthropic.",
    "Anthropic says it deletes what it gets this way within 30 days, with some exceptions. Its safety systems can flag something and keep it for up to 2 years, and the law can make it keep things longer.",
  ] },
  { id: "results", title: "What is kept from a photo check", points: [
    "The result is saved for 7 days, then deleted by itself. It holds the medicine name, strength, form and code read from the label, what the pills looked like, where they were in the photo, the answer and the time. It also holds how much AI text the check used and what that cost. It does not hold your photos.",
    "Notes of what each photo showed are kept for 7 days too, under random codes. They are there so a red answer that got lost on its way, or came from an earlier photo, still counts when you check again.",
    "When you start a check, the page makes up a random number for the bottle. The page also numbers each try at “Check one pill”, so a try that broke off isn't forgotten. The notes are kept under the bottle's number too, so “Check my pills”, “Check one pill” and what you type know about each other. These numbers say nothing about you.",
    "If a pill couldn't be read, the page asks what became of it. When you say that it is the same pill in a new photo, that you took it out of the bottle, or that it was no pill, that is kept with those notes for 7 days. If you took it out, every matching result after that says so, on its saved page too. The notes also hold a scrambled code made from the photos, to notice when the same photo comes back. It can't be turned back into a photo.",
    "The AI also reads the pharmacy name and directions. Those are thrown away right after.",
    "The result has its own link with a long random code. Anyone who has the link can open it, so share it only with people you trust. That page never says the pills are fine. It shows the date of the check, what was read, and whether another check with the same random bottle number came out red or without a clear answer. It also passes on that number, so a new check from that page can know what was already found. Two people who check the same bottle on two phones start with two numbers. If one of them opens the other's saved page, that browser keeps both numbers. With its next check the server notes, for 7 days, that they are the same bottle. It does that for up to 20 numbers at a time, the newest ones. From then on, what either of them finds counts for both, and it shows on both saved pages. Until then, one check doesn't know about the other.",
    "To finish a check, a few things are kept for a shorter time: the label reading for 1 hour after your last label photo, a check waiting for the pill's other side for 10 minutes, and the AI's readings for 15 minutes so a retry doesn't start over. A scrambled code made from your photos is kept for 15 minutes too, so a retry isn't counted twice. It can't be turned back into a photo.",
    "These are kept in a database run by Upstash.",
  ] },
  { id: "typed", title: "When you type what's on your pill", points: [
    "What you type goes to this site's server to be compared with the records. No AI is used, and I don't save your result. A note with a random number for the typed pill, what it looks like, whether it fits your label, and what you said about a pill that couldn't be read is kept for 7 days under the bottle's random number.",
  ] },
  { id: "records", title: "Looking up the FDA records", points: [
    "The server asks two public services of the National Library of Medicine, RxNav and DailyMed, about the medicine. They get the medicine's name, strength and form, its code, or both. If a pill looks like a different medicine, that medicine's name can go to them too. The question comes from the server, so they don't get your internet address or your photos.",
    "Their answers are kept for up to 2 days to make the next check faster. The medicine that was looked up is kept with the answer, but not who asked.",
  ] },
  { id: "limits", title: "Your internet address, and keeping the site fair", points: [
    "The site runs on Vercel, a hosting company. Vercel gets your internet (IP) address, the page you open, the time and what kind of browser you use. Any web host gets these.",
    "To stop one visitor from using up everyone's checks, I turn your internet address into a scrambled code and count checks under it. The code changes every day, and each count is deleted within about 2 days. The address itself is not saved in my database.",
    "If a whole-bottle check fails, your browser sends a short note: what kind of failure, which try it was, how long it took, how big the photos were, whether it was a second photo, the error's name and web error number, and whether you were online. The server adds whether it was an iPhone or iPad, an Android phone or something else. It never has photos or what was read.",
    "When a label read or a bottle check fails, the server also logs the kind of error and where in the code it happened. Nothing about you or your photo is in that line.",
    "The server also writes down which AI model ran and how much text it used, with nothing about who asked. These notes sit in Vercel's records, and Vercel's own rules say how long.",
  ] },
  { id: "device", title: "What stays on your device", points: [
    "The site sets no cookies. Your browser's history keeps the pages you opened, including any result links.",
    "Your browser's storage keeps a small note for each bottle number, for a day after its last check: the random number, which other numbers count as the same bottle, whether it came from a saved page, what kind of answer its checks brought and when, the random numbers of checks that never brought an answer, and the link to a red answer if there was one. It is there so a new tab doesn't forget what was already found. Opening any saved result adds that bottle's number and never pushes out one that was there. If that page is about another bottle, press “Check a different bottle” before you check yours. That deletes the notes about the bottle you were checking, and the link to its red answer. If a check of it wasn't fine or never brought an answer, its random numbers stay until that day is over, with what kind of answer it was and when. Another tab that still shows that bottle needs them.",
    "Each tab also keeps the numbers of the bottle it is on, and the link to its red answer if there was one, for a day after you last used it. If you type the address again in that tab, it still knows its own bottle. This ends when you close the tab, and “Check a different bottle” deletes it. If your browser refuses this storage, the tab keeps them in its own name instead.",
    "Someone else who uses this browser within that day sees that there was a check, and can open a red answer. On a shared computer, press “Check a different bottle” when you are done.",
    "The bottle's random number, any other numbers that count as the same bottle, and the link to a red answer are put at the end of the page address, so a reload doesn't forget them. They stay in your browser's history. If you send someone that address, they get them too, and with the link to a red answer they can open that result. “Check a different bottle” takes them all out of the address too.",
  ] },
  { id: "links", title: "Links to other sites", points: [
    "Links to DailyMed, PubMed, GitHub and other sites open those sites, which have their own privacy rules.",
  ] },
  { id: "young", title: "If you are under 18", points: [
    "Second Look never asks your name or age. Check medicine with a parent or guardian, and ask a pharmacist before you take a pill you are not sure about.",
  ] },
];

export const PRIVACY_REMOVE = [
  "Saved results delete themselves after 7 days. There is no list of visitors, so I can't look up a result by your name.",
  "If you want one gone sooner, or have a question, write to me on the project's public GitHub page. It needs a GitHub account, and anyone can read what you write there, so please don't post your result link, your medicine or anything about your health. Just say you want a result removed, and I will work out a private way to do it.",
] as const;

export const PRIVACY_LINKS = [
  { label: "Anthropic: how long it keeps data", href: "https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data" },
  { label: "Vercel's privacy notice", href: "https://vercel.com/legal/privacy-notice" },
  { label: "Upstash's privacy policy", href: "https://upstash.com/trust/privacy.pdf" },
] as const;
