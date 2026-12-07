# Store listing

Limits come from the Apple App Store Connect and Play Console help pages (checked 2026-12-06). Counts below were measured with a script. Anything marked "verify" was not confirmed.

## Shared text

**App name** (App Store 30 max, Google Play 30 max):

```
Curb: Free Stuff Alerts
```

Counted: 23

**Subtitle** (App Store, 30 max):

```
Free curbside finds, Berkeley
```

Counted: 29

**Short description** (Google Play, 80 max):

```
Get an alert when someone puts free stuff on the curb near you in Berkeley.
```

Counted: 75

**Promotional text** (App Store, 170 max, optional):

```
Spot free stuff on the curb? Snap a photo and nearby neighbors get an alert. No account, no sign up.
```

Counted: 100

**Full description** (App Store 4,000 max, Google Play 4,000 max; target under 1,500):

```
Curb tells you when free stuff shows up on the curb near you in Berkeley.

Walking past a free couch, a box of books or a bike? Open Curb, take a photo, and people within walking range get an alert a few seconds later.

How it works
- Take a live photo of the item. Gallery uploads are not allowed.
- Every photo is checked on our server before anyone is notified.
- Neighbors in range get an alert with the item type and a rough distance.
- Tap the alert to see the photo and open the spot in Maps.

Built to be fair and safe
- No accounts. You never give a name, email or phone number.
- Only a rough point, about 100 meters wide, is ever shown. Exact locations stay private.
- You choose how far you want alerts to reach and which kinds of items you care about.
- Posters get one reminder after a day: is it still there? No answer and the post expires.
- Found nothing there? Tap Not here. Two people standing nearby take the post down.
- Report any post. Posts with several reports are hidden for review.
- Devices that post unsafe photos are banned.

Your privacy
- No ads. No tracking. No selling data.
- Location is used only while the app is open.
- Delete your data any time in Settings.

Tip: frame the item, not the house, and keep people out of the photo.

Questions or problems: {CONTACT_EMAIL}
```

Counted: 1307

**Keywords** (App Store, 100 max, comma separated, no spaces after commas):

```
free stuff,curb alert,giveaway,freebies,berkeley,furniture,secondhand,zero waste,neighbors,reuse
```

Counted: 96

**Category suggestion:** App Store primary Lifestyle, secondary Utilities (verify, Social Networking is also possible but invites stricter user generated content review). Google Play: Lifestyle (verify). 

**Content rating:** answer the questionnaires honestly. The app has user generated photos that are screened, so say it has user generated content. Do not claim there is no UGC.

**Support URL:** {SUPPORT_URL} (can be the hosted privacy policy page if there is no site). **Privacy policy URL:** {PRIVACY_URL}.

## App Store privacy label answers

Match SPEC section 11. Data is not linked to identity and not used for tracking.

| Data type | Collected | Linked to identity | Used for tracking | Purpose |
|---|---|---|---|---|
| Precise location | Yes | No | No | App functionality |
| Photos or videos | Yes | No | No | App functionality |
| Device ID | Yes | No | No | App functionality (ban enforcement, abuse prevention) |
| Contact info, name, email, phone | No | n/a | n/a | n/a |
| Usage data, diagnostics, advertising data | No | n/a | n/a | n/a |

Notes: the push token and anonymous user id are stored by us and count under Device ID (verify the wording in the questionnaire). Tracking: No. Apple's "Data not linked to you" is the right bucket.

## Google Play Data safety answers

| Question | Answer |
|---|---|
| Does the app collect or share required user data types? | Collects yes. Shares no (verify: Google Cloud Vision and Expo act as service providers processing data for us, which Play usually does not count as sharing; check the current definition) |
| Is all data encrypted in transit? | Yes |
| Can users request data deletion? | Yes, in the app (Settings, Delete my data), and by email |
| Approximate location | Not collected (verify; the app stores a precise point) |
| Precise location | Collected. Purpose: app functionality. Not shared. Optional: no (needed for the core feature) |
| Photos | Collected. Purpose: app functionality. Not shared |
| Device or other IDs | Collected (anonymous id, push token, hashed Android ID). Purpose: app functionality, fraud prevention and security. Not shared |
| Personal info, financial info, messages, contacts, web history | Not collected |
| Ads | The app has no ads |

## App Review notes

Plain text to paste into the App Review Information notes field (4,000 max, verify) and the Play app access and content notes.

```
Curb helps people in Berkeley find free items left on the curb.

No accounts, by design. The app signs in silently with an anonymous session, so there is no login and no demo account to give you. Allow location when asked. Alerts only reach devices that opened the app in the last 7 days.

Camera: posting uses the live camera only. There is no gallery upload.

Guideline 1.2 (user generated content):
1. Filtering. Every photo is screened on our server by Google Cloud Vision before anyone is notified. Unsafe photos (adult, violent, graphic) are deleted, never shown, and the device gets a strike. Photos that do not show an item, such as screenshots, flyers or selfies, are rejected.
2. Reporting. Every post has a Report button. Three reports from different devices hide the post until a person reviews it. We review hidden posts at least once a day.
3. Blocking. Devices with three strikes are banned for 30 days. Bans survive reinstall where the platform allows (Apple DeviceCheck, hashed Android ID). We can stop all posting at once with a kill switch.
4. Contact. Our contact email is {CONTACT_EMAIL}. It is shown in the app on the welcome screen, in Settings and on the banned screen.

Privacy: no ads, no tracking, no data sales. A privacy policy is linked in the app and in the store listing. Users can delete their data in Settings.

For review, a test post near the reviewer shows the full flow. Contact us at {CONTACT_EMAIL} if you want help testing.
```

## Measured character counts

| Field | Limit | Measured |
|---|---|---|
| App name | 30 | 23 |
| Subtitle | 30 | 29 |
| Short description | 80 | 75 |
| Promotional text | 170 | 100 |
| Full description | 1,500 target, 4,000 store max | 1307 |
| Keywords | 100 | 96 |
| Review notes | 4,000 (verify) | 1464 |
