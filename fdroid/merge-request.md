## Abstract for new app inclusion

### Please introduce the functions and usage of your app in summary, and also attach some screenshots.

Greenbit is a private, offline-first app for **tasks, Markdown notes and habits**. It has no accounts, ads or trackers, and all data stays on the device.

- **Tasks:** projects, priorities, labels, due dates and recurring tasks. Natural-language quick add: typing `Call mum tomorrow 6pm #Family p1` fills in the date, time, project and priority. Reminders arrive as notifications with Complete and Snooze actions.
- **Notes:** Markdown that formats as you type, with checklists, tables, code highlighting and a raw source view.
- **Habits:** daily, weekly or monthly habits with minimum, target and stretch goals. Each habit is drawn as a plant that grows as you keep it up. There are streaks, milestones, a calendar and an insights page.
- **Home-screen widgets** (Jetpack Glance), all native: Tasks (with checkboxes and quick add), Habits (one-tap ＋), Single habit, Notes and Insights. They work without opening the app.
- **Optional end-to-end encrypted sync** between devices. Data is encrypted on the device with AES-256-GCM, and the relay only stores ciphertext. The relay is part of the same AGPL repo and can be self-hosted. Sync is off by default.
- Full export and import of a JSON backup.

| Today | Quick add | Note | Habits | Insights | Upcoming (dark) |
| --- | --- | --- | --- | --- | --- |
| ![](https://raw.githubusercontent.com/amirsaeed671/Greenbit/main/fastlane/metadata/android/en-US/images/phoneScreenshots/1-today.png) | ![](https://raw.githubusercontent.com/amirsaeed671/Greenbit/main/fastlane/metadata/android/en-US/images/phoneScreenshots/2-quick-add.png) | ![](https://raw.githubusercontent.com/amirsaeed671/Greenbit/main/fastlane/metadata/android/en-US/images/phoneScreenshots/3-note.png) | ![](https://raw.githubusercontent.com/amirsaeed671/Greenbit/main/fastlane/metadata/android/en-US/images/phoneScreenshots/4-habits.png) | ![](https://raw.githubusercontent.com/amirsaeed671/Greenbit/main/fastlane/metadata/android/en-US/images/phoneScreenshots/5-insights.png) | ![](https://raw.githubusercontent.com/amirsaeed671/Greenbit/main/fastlane/metadata/android/en-US/images/phoneScreenshots/6-upcoming-dark.png) |

### Please elaborate why you wrote this app. Please highlight the unique functions it provides over other similar apps in F-Droid.

I wanted tasks, notes and habits in one calm app, without an account or a cloud service holding my data. Usually that means three separate apps, and the polished ones in this space are proprietary and cloud-first.

What Greenbit offers over similar apps in F-Droid:

- **Tasks, notes and habits in one place.** Notes and tasks share projects, and one backup covers everything.
- **Natural-language quick add** with live highlighting, also available as a popup straight from the widget.
- **Habits with ranges** (minimum / target / stretch), not just done / not done, and per-day, per-week or per-month frequency.
- **Five native home-screen widgets.** They are drawn from a local mirror of the data, so they update and sync without opening the app.
- **Optional end-to-end encrypted sync, with a relay you can host yourself.** The same app also runs in a browser, so a laptop can sync with the phone.

About Quality point 6: the app is not a website wrapper. The web UI is built from source and bundled into the APK (Capacitor), and it works fully offline. The widgets, reminders, background sync and popups are native Kotlin.

## Checklist

### Policy

* [x] The app complies with the [inclusion policy](https://f-droid.org/docs/Inclusion_Policy). _Pay special attention to Quality point 6._
* [x] The original app author has been notified (and does not oppose the inclusion). If you are not the author, please paste the link of the reply from the author. *(I am the author.)*
* [x] The upstream app source code repo contains the app metadata in a [Fastlane](https://gitlab.com/snippets/1895688) or [Triple-T](https://gitlab.com/snippets/1901490) folder structure. The summary and description must be included and images, icon, and changelog should also be provided for better user experience. The `en-US` locale must be included.

### Docs

* [x] Please read [the guide](https://gitlab.com/fdroid/fdroiddata/-/blob/master/CONTRIBUTING.md) first if this is your first contribution.
* [x] Please make sure your metadata follows the best practice in [our templates](https://gitlab.com/fdroid/fdroiddata/tree/master/templates).
* [x] Please read the [Build Metadata Reference](https://f-droid.org/docs/Build_Metadata_Reference/) and make sure your metadata is valid.
* [x] Please read the [Quick Start Guide](https://f-droid.org/en/docs/Submitting_to_F-Droid_Quick_Start_Guide/).

### Merge Request Setup

* [x] The title of this merge request should follow "New app: app name" format.
* [x] Please make sure your fdroiddata fork is public and your branch is not protected. See <https://docs.gitlab.com/user/project/repository/branches/protected/>.
* [x] Please read [our Git guide](https://gitlab.com/fdroid/wiki/-/wikis/Tips-for-fdroiddata-contributors/Git-Usage) if you don't know how to rebase your branch. Don't rebase your branch if there is no conflict.
* [x] All related [fdroiddata](https://gitlab.com/fdroid/fdroiddata/issues) and [RFP issues](https://gitlab.com/fdroid/rfp/issues) have been referenced in this merge request *(there are none)*
* [x] Please only submit one app in one MR.

### Metadata

* [x] Metadata must be put in `metadata/<applicationId>.yml`.
* [x] Metadata must be a valid YAML file.
* [x] Metadata must use LF as line ending.
* [x] Don't add summary/description/changelog/images or anything that should be provided in upstream repo. Please check the Changes tab to make sure there is no other unrelated files added in the MR.
* [x] Releases are tagged and auto update is enabled unless there is a special reason.
* [x] There is an issue tracker and contact info of the author so that we can report bugs and contact the author.
* [x] An AuthorName must be added. It doesn't need to be the real name.
* [x] External repos are added as git submodules instead of srclibs. You can update git submodules without opening an MR in this repo and the submodule is covered by our scanner. *(There are no external repos. npm dependencies are installed from the lockfile with `npm ci`. The npm build tools' prebuilt binaries run only at build time and are not packaged, hence `scanignore: node_modules`.)*
* [x] Enable [Reproducible Builds](https://f-droid.org/docs/Reproducible_Builds). We'll use your signature for improved security/reliability, also allowing users to switch between different channels. Do note that if you don't enable reproducible build then the apk will be signed with our key so you can't enable it later. If you can't enable this, please add the reasons here. *(Enabled: `Binaries` plus `AllowedAPKSigningKeys`. Our CI builds the release APK twice from different paths and checks that the two are identical.)*
* [x] Setup abi split if the APK is large and the splitted ones can be much smaller. *(Not needed: the app has no native libraries.)*
* [x] Only the latest versions should be kept in the metadata before it's merged. If you update the metadata, please replace the old versions with the new ones.
* [x] Don't add any disabled versions in the metadata.
* [x] The `commit` field should be the full hash. Please don't use tag or branch in commit.

### Pipeline

* [ ] All pipelines should pass.
* [ ] All warnings and errors in the Reports tab should be fixed or explained.
* [x] F-Droid CI runners are under GitLab's FOSS program, so there's no need for you to pay for any CI time. If Gitlab starts asking for phone numbers or credit cards don't submit anything, just leave a note in the MR so we know we need to trigger the CI.

/label ~"New App"
