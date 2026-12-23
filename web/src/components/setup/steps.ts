// The wizard's pages: what each asks, in the magpie's words.

export type StepId = "welcome" | "indexers" | "client" | "folders" | "tmdb" | "mediaserver" | "login" | "done";

export const STEPS: { id: StepId; name: string; title: string; about: string; caw: string; optional?: boolean }[] = [
  { id: "welcome", name: "Welcome", title: "Hi, I'm magpie", about: "I find releases, hand them to your download client and put them in your library under their proper name. Let's connect a few things first.", caw: "Kraa!" },
  { id: "indexers", name: "Indexers", title: "Where should I search?", about: "Pick what you use to search torrent sites.", caw: "So many shiny things!" },
  { id: "client", name: "Download client", title: "Who does the downloading?", about: "I hand every torrent you pick to this app.", caw: "Off they go!" },
  { id: "folders", name: "Folders", title: "Where is my nest?", about: "Both folders as I see them. They have to be on the same disk.", caw: "Cosy!" },
  { id: "tmdb", name: "TMDB", title: "How do I know what's what?", about: "TMDB tells me the right title and year of every download. Its API key is free.", caw: "Now I know them all!" },
  { id: "mediaserver", name: "Media server", title: "Where do you watch?", about: "I tell it about new files, so they show up right away.", caw: "Popcorn?", optional: true },
  { id: "login", name: "Login", title: "Should I guard the nest?", about: "Without a login, everyone who can open this page can use it.", caw: "Nobody gets past me!", optional: true },
  { id: "done", name: "Done", title: "All set!", about: "You can change everything later in Settings.", caw: "Shiny!" },
];

export const PAGES = STEPS.slice(1, -1); // the ones with something to fill in
