# Adding a field or a station

## A new field
The postings come from the boards of about 80 technology companies (`BOARDS` in `jobs.ts`). Check first that they hire for the field: a map for cooks needs other boards, with a reader for them in `readBoard`.

1. **Agree on the jobs and the lines** with the user: at most 14 jobs and 10 lines. A line is a theme, not a job.
2. **`create_map`** with, for each job, the words found in the titles of its postings. `not` lists the words that exclude a title. The rules are those of `match.ts`: `=SOC` is case sensitive, `detect*` matches any ending, a space also matches a hyphen.
3. **`refresh_demand`**, then look at the number of postings per job. Under 30 for the whole map there is no trend. A job with hundreds more than the others has words that are too wide.
4. **`copy_skill`** for what another map already teaches (Python, Git, SQL...). The lesson, sources and coverage come along. Afterwards the copy lives its own life.
5. **`create_skill`** for the others, then sources until `get_uncovered` is empty.
6. Look at the map in the browser. The drawing in `net.js` needs nothing: it uses the drawn paths and a neutral palette for any map.

Aim at 30 to 60 stations. Each one must be asked for by real postings, or be a prerequisite of one that is.

## A new station
- **Search words** (`terms`): 5 to 15 phrases that postings really use. Test them with `read_recent_postings`. A word with a second meaning spoils the count.
- **Lesson**: written for somebody who does not know the word. Find the sources first, then write the points they can teach.
- **Points**: 4 to 6, concrete, in the order of learning.
- **Example**: small, real and correct. Run the code.
- **Sources**: three to six that teach, then two to read more.
- **Prerequisites**: only true ones. A circle is refused.
- **Level**: 1 start here, 2 working level, 3 specialist.
