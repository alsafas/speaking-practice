# Umbelievable

A speaking practice app that runs entirely in your browser. You talk; it does the rest.

## Try it on your computer

You need the project folder and Python, which many computers already have.

1. Unzip the project. You should have a folder called `speaking-practice` with `index.html` inside.
2. Open a terminal **in that folder**.
   - Windows: open the folder, click the address bar, type `cmd`, press Enter.
   - Mac: right-click the folder and choose Services, then New Terminal at Folder.
3. Type this and press Enter (on Windows, use `py` in place of `python3`):

       python3 -m http.server 8000

4. Open <http://localhost:8000> in Chrome, Edge, Firefox or Safari.
5. To stop, go back to the terminal and press Ctrl+C.

Double-clicking `index.html` does not work, because browsers block microphones and models on plain files.
If Python is missing, get it from <https://www.python.org/downloads/>.

## Put it online with GitHub Pages

1. Sign in at <https://github.com> and choose **New repository**.
2. Name it exactly `speaking-practice`, choose **Public**, and press **Create repository**.
3. On the next page, choose **uploading an existing file**.
4. Open your `speaking-practice` folder, select **everything inside it** (not the folder itself), and drag it onto the page. Wait for the list to finish, then press **Commit changes**.
5. Check that `index.html` is at the top level of the repository, not inside another folder.
6. Open **Settings**, then **Pages**. Under **Branch**, choose `main` and `/ (root)`, and press **Save**.
7. Wait a minute or two, then open `https://YOUR-USERNAME.github.io/speaking-practice/`.

The code is public. Your recordings are not: they stay in the browser you record with.
To update the site later, upload the changed files the same way.

## Change things

| To change | Edit |
|---|---|
| The app's name | `APP_NAME` in `js/config.js` (and the `<title>` in `index.html`, which shows for a moment while loading) |
| Topics, structures, stronger words | `js/topics.js` |
| When "like", "so" and similar words count | `js/fillers.js` |
| Clearer replacements for vague words | `js/vague.js` |
| Colours and layout | `css/style.css` |
| Where data is saved (for future sync) | `js/storage.js`, the only file that saves or loads |

If you have Node installed, `node --test "tests/*.test.mjs"` checks the counting rules.

## How fillers are found

1. **Speech model on your device.** [PitchPerfect Whisper-tiny](https://huggingface.co/alexcsl10/pitchperfect-whisper-tiny-verbatim) is a version of OpenAI's Whisper trained to keep "um" and "uh". It is 151 MB, downloads once from Hugging Face, and is then kept in your browser. A separate sound check looks for long, steady hums in places where the model heard no word.
2. **The browser's live recognition**, only if the model cannot run. It drops many ums and may send audio to an online service. The app says so first.
3. **Counting by hand**, only if both fail, and always optional.

## How accurate is it?

Measured on 29 minutes of real recorded speech by nine people, containing 130 ums and uhs:

| Test speech | Ums and uhs caught | Marked ones that were right | Other words wrong |
|---|---|---|---|
| One speaker acting out phone conversations, clear microphone | 96% | 96% | about 1 in 10 |
| Eight people in real meetings, headset microphones | 80% | 97% | about 1 in 5 |

These are small tests. Expect worse results with background noise or a microphone far away. Strong accents were not measured separately.

"Like", "so" and similar words are harder, because a computer has to guess whether they carry meaning. On about 2,200 labelled sentences that were not used to tune the rules (text only, so no transcription mistakes and no pauses to help):

| Word | Fillers caught | Marked ones that were right |
|---|---|---|
| you know | 97% | 99% |
| actually | 81% | 57% |
| like | 47% | 65% |
| so | 36% | 25% |

People also disagree about these, so treat them as a hint. If "so" annoys you, remove it in Settings. "Basically" is always counted, and "kind of" nearly always, except in phrases such as "what kind of". The test sentences don't label those two as fillers, so there is no accuracy figure for them.

The sound check for long hums found nothing extra in these tests, because the model had already heard them. It is a safety net.

Use the numbers to compare yourself with yourself. A change of one or two fillers per minute can be chance.

## Good to know

- Browsers can delete site data to save space, and Safari may do so after about a week without a visit. Use **Export my data** in Settings now and then.
- On an iPhone, video recordings and exports use a lot of space. Audio is the safe default.
- The transcript has no punctuation, because this model does not write any. New lines show pauses.
- If the model's page on Hugging Face ever disappears, new visitors get the backup in step 2. Browsers that already downloaded it keep working.
- In a category, topics repeat only once you have seen all 28 of them.

## Credits

Speech model: PitchPerfect Whisper-tiny, MIT, based on OpenAI Whisper (MIT) and trained on the AMI Meeting Corpus (CC BY 4.0). Model runtime: ONNX Runtime Web (MIT). Accuracy tests: DisfluencySpeech (Apache 2.0) and AMI (CC BY 4.0).

`model/` holds the model's wiring and word list. `model/build_model.py` made the two `.onnx` files; you never need to run it.
