// The link tiles a fresh install starts with. After the first start they live
// in the database and are edited in the admin panel, not here.

export const DEFAULT_LINKS = [
  {
    title: 'FAFGuessr',
    url: 'https://fafguessr.doodlepros.com',
    description: 'Name the map from an in-game screenshot. Wrong guesses damage your commander.',
    icon: 'guessr'
  },
  {
    title: 'FAF Daily',
    url: 'https://daily.faforever.com',
    description: 'Guess the FAF unit of the day, Wordle style.',
    icon: 'daily',
    note: 'Now hosted by FAForever'
  },
  {
    title: 'fafscribbl',
    url: 'https://fafscribbl.doodlepros.com',
    description: 'Draw and guess FAF units, maps and anything else FAF. No login, just a name.',
    icon: 'scribbl'
  },
  {
    title: 'ACU Skins',
    url: 'https://acu.doodlepros.com',
    description: 'Make your own ACU skins in the browser and install them locally.',
    icon: 'acu'
  },
  {
    title: 'FAF Tournaments',
    url: 'https://tournaments.faforever.com',
    description: 'Brackets, Swiss pairings and map vetoes for community tournaments.',
    icon: 'trophy',
    note: 'Now hosted by FAForever'
  },
  {
    title: 'FAF Web Client',
    url: 'https://webclient.faforever.com',
    description: 'Chat, replays, leaderboards and the vault in your browser, also on your phone.',
    icon: 'client',
    note: 'Now hosted by FAForever'
  },
  {
    title: 'FAF Audio',
    url: 'https://fafaudio.doodlepros.com',
    description: 'Turn audio files into sound banks FA can play.',
    icon: 'audio',
    minor: 1
  }
];
