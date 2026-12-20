/* Kip web: the only file you need to edit to point the web app at iCloud.
   See README.md for where the token comes from. */
var KIP_CONFIG = {
  // The iCloud container the iPhone app uses (KipCloudContainer in its Info.plist).
  CONTAINER: 'iCloud.app.kipbabylog.kip',
  // CloudKit Console > your container > Tokens & Keys > API Tokens. Allowed origin: https://kendrickkam40.github.io
  API_TOKEN: 'e39daffef52ed0a154ff40a328c43b7915339973aabecdcb93f354adf7614380',
  // 'development' while the iPhone app is installed from Xcode; 'production' for TestFlight / App Store builds.
  ENVIRONMENT: 'development',

  // Bump VERSION with every web release (the service worker cache is named after it, so phones pick it up).
  VERSION: '1.0.2',

  // Which iOS features this web build mirrors. When the iPhone app changes, add the change here
  // and port it, so the two stay in step. Newest first.
  CHANGES: [
    {
      version: '1.0.0',
      date: '2026-12-20',
      mirrors: [
        'Home: forecast completion ring (elapsed / (elapsed + best guess)), next-feed time and likely window, chance within the hour',
        'Kip speech bubble pattern notes (cluster time, long stretch, side balance) and minimum flags',
        'Status rings (last feed, sleep or awake, nappy) with detail sheets',
        'Feed timer: side switching, change start time, discard, Done with How did it end (asleep / settled / rooting), sore side, ended time',
        'Sleep and wake toggle, nappy sheet (Wee / Poo / Both)',
        'Add sheet: backdated feed or sleep, still feeding / still asleep timers, x min ago chips',
        'Her week strips, day sheet with edit (typeable minutes) and delete with Undo, summary for the nurse',
        'Patterns: cluster times, accuracy, side balance, cue learning, weight card and weigh-ins',
        'Self-tuning forecast (Engine.tune), same starting-point table (Prior.swift)',
        'Backup export and import in the baby-log format',
        'iCloud: shared KipLog zone, Entry / Weight / Timers records, newer-modified-wins, earliest feed wins a clash, duplicate sleep dedupe'
      ],
      notOnWeb: ['Live Activities and Lock Screen widgets', 'Feed-window notification', 'Automatic backup folder', 'Inviting people (done on the iPhone)']
    }
  ]
};
