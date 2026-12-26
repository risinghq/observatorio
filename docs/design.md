# Design

Values live in `app/web/src/styles.css`. This document names which token plays
which role and the rules a check cannot measure. A rule is added here when the
same correction is made twice.

## Overview

A duty sheet: plain, dense and quick to read, on a desk, on a phone at night and
on paper. Each page opens with the one fact that matters now. Lines separate
things, not cards.

## Colors

| Role                             | Token                             |
| -------------------------------- | --------------------------------- |
| Page                             | `--surface`                       |
| Field, open row                  | `--surface-raised`                |
| Hovered or chosen row            | `--surface-chosen`                |
| Text, secondary text, notes      | `--ink`, `--ink-2`, `--ink-muted` |
| Row line, section line           | `--line`, `--line-strong`         |
| Link and action                  | `--accent`                        |
| Figure from the news             | `--press`                         |
| Figure from police reports       | `--police`, `--police-soft`       |
| Days that need care, watch hours | `--care`, `--care-line`           |
| Today, chosen district           | `--today`                         |
| Dark hours                       | `--night`                         |
| Counts on a map                  | `--ramp-none` to `--ramp-5`       |

Yellow means somebody needs care or watching. Nothing else is yellow.

Inside `.by-police` the map ramp turns blue. Put it on the page or section whose
map counts police reports.

## Typography

| Role          | Token         |
| ------------- | ------------- |
| Page's fact   | `--text-xl`   |
| Section title | `--text-lg`   |
| Row, body     | `--text-base` |
| Secondary     | `--text-sm`   |
| Label, source | `--text-xs`   |

Headings are condensed and bold through the element defaults. A component does
not set them again.

## Layout

A list on a wide screen puts its facts in columns, so an eye runs down one kind
of fact. On a phone the same row stacks. Controls are `--control` high.

## Components

Start a new screen from the one closest to it:

| Screen kind             | Start from       |
| ----------------------- | ---------------- |
| Several short answers   | `today`          |
| People or places by day | `followup`       |
| A map beside its answer | `place`          |
| A long list of cases    | `acts/CaseTable` |
| A few cases in a page   | `acts/ActRow`    |

| Need                      | Use               | Instead of                |
| ------------------------- | ----------------- | ------------------------- |
| A page title              | `parts/Heading`   | A bare `h1`               |
| One question of a page    | `parts/Part`      | A bare `h2`               |
| Where a figure comes from | `Source`          | A sentence under the list |
| Dates of one victim       | `parts/DayLine`   | Dates in text             |
| Hours of the day          | `parts/HourStrip` | A table of hours          |
| Counts by month           | `parts/MonthBars` | A chart of its own        |
| Counts by district        | `parts/PlaceMap`  | A map of its own          |
| Colours on a canvas       | `map/paint.ts`    | A colour in the code      |

## Do's and Don'ts

- Say of every figure whether it comes from the news or from the police.
- Put how a figure is made behind "Cómo se calcula", not above the figure.
- Write phone rules as `@media screen`, because paper is as narrow as a phone.
- Give paper its own rules: no buttons, no accused group without its sources.
