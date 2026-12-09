# SportsLogos.Net site structure (as mapped on 2026-12-09)

Mapped with a handful of polite requests (an honest User-Agent and 2-3 s between requests). The owner approved collection for personal use.

## robots.txt (www.sportslogos.net)

```
User-agent: *
Disallow: /ajax/
Disallow: /google-auth/
Disallow: /account/
Disallow: /top-rated/?
Disallow: /search/?
Disallow: /*?sport_id=
Disallow: /*?league_id=
Sitemap: https://www.sportslogos.net/sitemap.xml
```

None of the pages the collector uses (`/teams/list_by_league/`, `/logos/list_by_team/`, `/logos/view/`) are disallowed. The collector parses robots.txt and refuses any disallowed URL.
Images are served from `content.sportslogos.net` (S3). Its `/robots.txt` returns 403 AccessDenied, so it has no rules, but the same rate limit still applies to it.

## Hierarchy

```
Sport      /leagues/list_by_sport/{sport_id}/{Sport}-Logos/
 └ League  /teams/list_by_league/{league_id}/{League-Name}-Logos/{ABBR}-Logos/
    │        MLB = 4, NFL = 7, NBA = 6, NHL = 1
    │        Sections (h2/h3): "{ABBR} Team Logos" (current teams),
    │        "{ABBR} League Related Logos" (league, All-Star, playoffs: skipped),
    │        "{ABBR} Teams of the Past Logos" (defunct/renamed teams; NHL has it,
    │        MLB's league page has no such section)
    │        Each team card: <a href="/logos/list_by_team/{team_id}/{Slug}-Logos/">
    │        with spans [display name, "1961 - Pres" | "1993/94 - 2005/06"]
    └ Team (franchise page)  /logos/list_by_team/{team_id}/{Slug}-Logos/
       │   One page for the whole franchise history: logos of earlier names
       │   (e.g. California Angels, Anaheim Angels on the Angels page) are listed
       │   in the same sections, and each card names the team identity it belongs to.
       │   Sections: h3 "{Team} {Category} History", followed by cards.
       └ Logo card  <a href="/logos/view/{logo_id}/{Slug}-Logo/{year}/{Category}"
           title="{Team} {Category} ({start} - {end|Pres})">
           .card-text spans: [team identity name ("A / B" when shared), season label]
           thumbnail: content.sportslogos.net/logos/{sport}/{team}/thumbs/{id}.gif
          └ Logo view page  /logos/view/{logo_id}/...  (301 to canonical slug)
              <meta property="og:image"        content="https://content.sportslogos.net/logos/.../full/{file}.png">
              <meta property="og:image:width"  / og:image:height>
              h3 "{Category} ({season label})" and a written description
```

Season labels: MLB/NFL use single years (`1961 - 1964`, `2011`, `2005 - Pres`). NHL/NBA use split seasons (`1993/94 - 1998/99`). Link titles give the end year of split seasons (`(1994 - 1999)`), so the collector reads the card label and stores **start years**.

Team-page categories seen and how they map to `logos.type`:

| Site category | type | | Site category | type |
|---|---|---|---|---|
| Primary Logos | primary | | Jersey Logos | jersey |
| Alternate Logos, Batting Practice Logos | alternate | | Home/Road/Dark/Light/Alternate/Practice/Special Event Uniforms | jersey (`source_category` keeps the detail) |
| Wordmark Logos | wordmark | | Memorial Logos, Patches | patch |
| Cap Logos, Caps | cap | | Anniversary Logos | anniversary |
| Special Event, Event, Playoffs, Champion Logos | event | | | |

Skipped: Player Logo Pages, Gear For Sale, Stadium Logos, Misc Logos, Unused Logos, Pocket Schedules, Programs, Ticket Stubs, Playing Surfaces. The collector logs any category it doesn't recognize, so new ones show up in the log.

## Coverage notes

- **Current teams:** MLB 30, NHL 32 (and NFL 32, NBA 30 expected) from each league page.
- **Historical teams:** a franchise page already includes every earlier identity, for example Mighty Ducks of Anaheim on the Ducks page, and California/Anaheim Angels on the Angels page. The NHL league page also lists 33 "Teams of the Past", which covers defunct clubs with no successor (Hartford Whalers, Montreal Maroons, ...). Logos that appear on both pages are deduplicated by `logo_id`.
- **Gap, MLB:** the MLB league page lists only the 30 current clubs. Defunct clubs with no current successor (19th-century and Federal League clubs, for example) aren't linked there. The year index pages (`/teams/list_by_year/{id}/{year}-...`) look like the way to find them. That isn't implemented yet and needs mapping before the full MLB run (open question).
- **Request cost:** about 2 requests per logo (view page + image) plus 1 per team page. The Angels sample has 152 logos in collected categories, so about 305 requests or about 13 minutes at 2-3 s each. For a full league, estimate around 30 teams × about 150 logos ≈ 9,000 requests ≈ 6 h per league.
