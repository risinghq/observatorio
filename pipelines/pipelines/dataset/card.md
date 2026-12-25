---
pretty_name: Observatorio, Peruvian crime news
language:
  - es
license: other
license_name: private-research-use
size_categories:
  - 100K<n<1M
configs:
  - config_name: cases
    default: true
    data_files: cases.parquet
  - config_name: case_steps
    data_files: case_steps.parquet
  - config_name: case_groups
    data_files: case_groups.parquet
  - config_name: case_details
    data_files: case_details.parquet
  - config_name: victims
    data_files: victims.parquet
  - config_name: suspects
    data_files: suspects.parquet
  - config_name: reports
    data_files: reports.parquet
  - config_name: articles
    data_files: articles/*.parquet
---

# Observatorio: Peruvian crime news

News stories from Peruvian outlets and state bodies since January 2025, and the
crimes a language model found in them. Stories that tell one crime are joined
into one case.

**Keep it private.** The stories belong to their outlets, and they name
suspects, victims and minors. Do not share the files or publish the text. Cite a
story by its `url`.

## Load it

Ask for access, then run `hf auth login` once.

```python
from datasets import load_dataset

cases = load_dataset("{repo}", "cases", split="train")
```

To read only some months of stories:

```python
stories = load_dataset("{repo}", "articles", data_files="articles/2026-1*.parquet", split="train")
```

## How the tables join

```text
articles.id = reports.article_id
reports.case_id = cases.id = case_steps.case_id = case_groups.case_id
reports.step_id = case_steps.id
case_details.case_id = victims.case_id = suspects.case_id = cases.id
```

Count crimes with `cases`. One case can have many reports.

## articles

One row per story, in one file per month of publication. Stories without a date
are in `articles/undated.parquet`.

| Column           | Meaning                                                         |
| ---------------- | --------------------------------------------------------------- |
| `id`             | The story                                                       |
| `url`            | Its address                                                     |
| `outlet`         | The outlet or state body                                        |
| `title`          | Its headline                                                    |
| `published`      | The day it came out                                             |
| `text`           | Its full text                                                   |
| `read_for_crime` | Whether the model read it. The rest have too few words of crime |
| `copy_of`        | The first story with exactly the same text, or null             |

## cases

| Column                               | Meaning                                                      |
| ------------------------------------ | ------------------------------------------------------------ |
| `id`                                 | The case                                                     |
| `crime`                              | The kind of crime                                            |
| `outcome`                            | The furthest the press says it got, such as `captura`        |
| `date`                               | When the crime happened. Read it with `dated`                |
| `dated`                              | How exact `date` is, see below                               |
| `moved`                              | The last arrest, seizure or sentence, if over a week later   |
| `told`                               | The day of its first story                                   |
| `ubigeo`                             | INEI code: 2 digits a department, 4 a province, 6 a district |
| `department`, `province`, `district` | The names of that code                                       |
| `spot`                               | A named public place, such as a market or a prison           |
| `summary`                            | What happened, written by the model                          |
| `method`, `weapon`                   | How, and with what                                           |
| `arms`                               | `fuego`, `explosivos` or `blanca`                            |
| `target`                             | The victim's line of work                                    |
| `stories`                            | How many stories tell it                                     |
| `muertos` to `agentes`               | People counted by their part. Null is not told, not zero     |

`dated` says what `date` is:

| Value | `date` is                                          |
| ----- | -------------------------------------------------- |
| 0     | The publication day: the press does not say when   |
| 1     | The day                                            |
| 2     | Only the month is known                            |
| 3     | Only the year is known                             |
| 4     | The day of the first later step, such as an arrest |

Leave out 0 and 4 to study when crimes happen.

`case_steps` holds the moments of a case: the attack, an arrest, a sentence.

`case_groups` holds the gangs the press names in a case. `role` is what the
press says of the gang. `backing` is who says it: `oficial` for a state body,
`varios` for two or more outlets, `uno` for one.

## case_details, victims and suspects

A closer read of the violent cases: homicide, contract killing, extortion, armed
attack and kidnapping. A model reads the two longest stories of each. Null means
the stories do not say, so report how many cases have a field before you use it.

| Column in `case_details`       | Meaning                                                       |
| ------------------------------ | ------------------------------------------------------------- |
| `scene_read`, `attack_read`    | Whether each half was read: up to `doing`, and from `amount`  |
| `hour`, `shift`                | When it happened: 0 to 23, and the part of the day            |
| `setting`, `doing`             | The kind of place, and what the victims were doing            |
| `amount`, `currency`, `period` | The money demanded, and how often. The first or lowest figure |
| `threats`                      | Every way the victim was threatened or attacked               |
| `attackers`, `vehicle`         | How many carried it out, and how they came or fled            |
| `relation`                     | What the attacker was to the victim                           |
| `feminicide`                   | True when a story calls it a feminicide or an attempt         |
| `motive`                       | The motive the press, police or family give, even a guess     |
| `attack_model`                 | The model that read from `amount` on. Check a result by model |

`victims` has one row per person hurt or threatened: `harm`, `sex`, `age` and
`trade`. `suspects` has one row per person held, sought or accused: `sex`, `age`
and `nationality`. Unknown attackers are only in `attackers`. Neither table
holds names. The press gives a nationality more often when it is foreign, so do
not use it as a share of all suspects. `attackers` includes whoever drove, kept
watch or waited to flee.

## reports

What one story says of one crime, as the model read it.

| Column       | Meaning                                                                                 |
| ------------ | --------------------------------------------------------------------------------------- |
| `article_id` | The story                                                                               |
| `case_id`    | The case. Null when the story only mentions the crime in passing                        |
| `step_id`    | The moment of the case it tells                                                         |
| `joined_by`  | `nuevo` opened the case, `palabras` shared words, `modelo` a model, `analista` a person |
| `news`       | `nuevo` a recent crime, `paso` a new step, `recuerdo` only a memory                     |
| `date`       | The day of the outcome, such as the arrest                                              |
| `happened`   | When the crime took place: a day, a month or a year                                     |
| `evidence`   | The words of the story that say when                                                    |

The other columns mean the same as in `cases`, before places and dates are
settled.

## Limits

- **It is what the press says.** A suspect, a gang or an arrest here is no proof
  of guilt. No news of an arrest is no proof that there was none.
- **It does not measure crime.** Outlets cover some places and crimes far more
  than others. Use police reports for rates.
- **A model read the stories.** It misses some crimes and gets some dates and
  kinds wrong. Check the story before you cite a case.
- **Some crimes are missing.** A story is not read when its only word of crime
  is in the text and not in the title.
- **Outlets start at different dates.** Check an outlet's first month before you
  compare periods.
- **It changes.** Each update can join, split or correct cases. Note the commit
  you used.
