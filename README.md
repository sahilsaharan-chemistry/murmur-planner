# Murmur — a daily planner you talk to

Works in the browser on phone, laptop and iPad. No app store, no server, no subscription.

## Features
- **Just say it**: speak or type "did my walk, drank 2 glasses, slept 7 hours, call mum at 6pm, move dentist to friday".
- **Your day** cards: sleep dial, water glass (+glass / +bottle / undo), move-my-body slider and steps, habit of the week, supplements, streaks (sugar-free etc.), thought of the day, side quest, 1-minute breathing, and a *Rough day?* minimum mode.
- **Coach Pip** and a **Tip** button on each card, based on your last 7 days.
- **Week** time grid: tap to add, drag to move, .ics import and export for Google or Apple Calendar.
- **Lists** (Inbox, Groceries, Home, Ideas, plus your own) and **Notes**.
- **Goals** with steps and progress.
- **Year & insights**: energy heatmap, sleep, water and mood averages, and a year calendar.
- **Gym**: log every set with its own reps and weight, see last time's numbers next to each set, save plans (Push day, Leg day), track progress charts, PRs and this week vs last week.
- **Monthly wrap**: a story-style recap at the end of every month.
- **Profiles**: several people on one device, each with their own private planner and sync. Share the app link with friends so they get their own.
- **Quick workout** (5, 12 or 20 min), **7-day challenge**, **Your stars** from your birthday, and 28 **medals**.
- **Opening animation**: your tasks swirl into a glowing ring and open into a wheel menu (once a day, every open, or off).
- **8 colour styles**: Lavender haze, Plum & champagne, Violet night, Midnight & silver, Graphite & mint, Rose & blush, Forest & gold, Champagne & caramel.
- **Plan your year** setup: pick a style, goals and daily habits.
- Daily routines, cycle tracking, undo, backup, works offline.

## Same account on every device
1. Open the app → **Me** → follow the 3 steps to create a GitHub token with only the `gist` permission, then paste it.
2. Tap **Copy setup link** and open that link on your other devices.

Your data is stored in a secret gist on your own GitHub account (`murmur-planner.json`). Nothing is stored in this repo.

## PhD planner (`phd/`)
A separate day-by-day planner page, opened from Murmur's **PhD planner** button (on a phone: **Me → PhD planner**).
- Today (schedule, focus, top 3, lab log, meals, evening review, coach), Week review, Gym log (weight and reps for every set, last time's numbers, best lifts), Plan, Track, Progress (year calendar and medals) and Setup.
- **How do you feel?** on Today: tap a feeling (anxious, overwhelmed, can't focus, lonely and more) and get a Bhagavad Gita verse in English with one line for the day. "Another verse", keep your favourites, or just say "feeling anxious".
- Say or type updates such as "deep work done, bench 60 kg x 8, 62.5 x 6, lost 30 min". It works on the device, without any AI service.
- It uses the same GitHub sign-in as Murmur and saves to `phd-planner.json` in the same secret gist.
- The plan itself is not in this repo. You load your own plan file once, and from then on it lives only in your secret gist.

## Install like an app
- **iPhone / iPad (Safari):** Share → Add to Home Screen.
- **Android (Chrome):** menu → Install app.
- **Laptop (Chrome / Edge):** install icon in the address bar.

Voice works in Chrome, Edge and Safari. Where it doesn't, use the keyboard's mic.
