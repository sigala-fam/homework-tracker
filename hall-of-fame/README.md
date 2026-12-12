# 🏆 TaskNest Hall of Fame

This folder keeps the early looks of TaskNest, so they can always be seen again, even after the design or the logo changes. Nothing in here is used by the website. It's just for remembering how TaskNest started.

## The original logo

<img src="logo/original-icon.svg" width="96" alt="The original TaskNest icon: a purple-to-pink square with a white check mark"> &nbsp; <img src="logo/original-logo.svg" width="320" alt="The original TaskNest logo: the gradient icon next to the word TaskNest">

The first TaskNest logo was added on **May 27, 2026**, and was used until **December 12, 2026**, when TaskNest switched to the "paper tile" logo. Before that, the app used a 📚 emoji as its logo. It's a rounded square that fades from purple (`#A855F7`) to pink (`#EC4899`), with a white check mark, next to the word **Task**Nest (bold "Task", light "Nest") in a deep purple gradient (`#6D28D9` to `#9333EA`). At first the words had a thin purple line under them in the app's top bar.

| File | What it is |
|---|---|
| [`logo/original-icon.svg`](logo/original-icon.svg) | The icon on its own (also the browser tab icon) |
| [`logo/original-logo.svg`](logo/original-logo.svg) | The icon and the "TaskNest" words together |
| [`logo/tasknest-profile-picture.png`](logo/tasknest-profile-picture.png) | The big square version, used as a profile picture |
| [`logo/original-logo-css.txt`](logo/original-logo-css.txt) | The original code that drew the logo on the page |

## How TaskNest looked over time

### May 24, 2026: day one, called "Milanote 2.0"
TaskNest started out with the name **Milanote 2.0** and a 📚 emoji. It already had the Board, Calendar and Plan tabs, with A-Day and B-Day columns for classes.

![TaskNest on its first day, called Milanote 2.0](screenshots/v1-may24.png)

### May 27, 2026: the TaskNest name and logo
Three days later it got its real name and the gradient check mark logo, in the app's top bar, on the sign-in screen and in the browser tab.

![The sign-in screen with the first TaskNest logo](screenshots/logo-may27.png)

### December 11, 2026: the front page at Version 2.9
The front page as it looked on December 11, 2026, right before the redesign: "Homework, sorted.", with Midnight lying on the sign-up button and a little tilted picture of a board.

![The TaskNest front page at Version 2.9, light mode](screenshots/v29-dec11.png)
![The TaskNest front page at Version 2.9, dark mode](screenshots/v29-dec11-dark.png)

## Big moments

| Date | What happened |
|---|---|
| May 24, 2026 | First version ("Milanote 2.0"), then Firebase sign-in and cloud saving the same day |
| May 26, 2026 | First big redesign: violet color, frosted glass, dark mode |
| May 27, 2026 | Named **TaskNest**, with the gradient check mark logo |
| June 30, 2026 | Big tasks get split across several days in the daily schedule |
| August 4, 2026 | **Midnight**, the pixel black cat, moves onto the sign-in screen |
| October 11, 2026 | Front page, legal pages and the suggestion box |
| October 14, 2026 | The What's New page |
| November 3, 2026 | Version 2.5: smarter Plan, the check-off animation, due date colors |
| December 2, 2026 | Version 2.6: edit in place, TaskNest's own date picker |
| December 4, 2026 | Version 2.7: the Paper design |
| December 8, 2026 | Version 2.8: TaskNest-style pop-ups |
| December 11, 2026 | Version 2.9: live sync and the save status |

The full list of changes is on the What's New page ([`updates.html`](../updates.html)).

## Bringing back an old version

Git keeps every version of TaskNest. To look at one again, this command makes a copy of how the whole project looked on a certain day, without changing anything:

```bash
git worktree add ../tasknest-old 56763cb
```

| Version | Code to use |
|---|---|
| Day one, "Milanote 2.0" (May 24) | `0e1e627` |
| First TaskNest logo (May 27) | `63211f7` |
| Version 2.9 (Dec 11) | `56763cb` |
