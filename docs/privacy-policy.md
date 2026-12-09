# Curb Privacy Policy

Effective date: {EFFECTIVE_DATE}

Curb is run by Tanmay Kallakuri. Questions or requests: {CONTACT_EMAIL}

This page says what Curb stores, why, and for how long.

## The short version

- No accounts. You never give a name, email, phone number or contacts.
- No ads. No analytics tools. No tracking.
- We do not sell or share your data for marketing.
- You can delete your data inside the app at any time.

## What Curb stores

| Data | Why | How long |
|---|---|---|
| An anonymous id created when you open the app. It is not linked to your name. | So the app can tell your phone apart from others. | Until you delete your data. |
| Your push notification token. | To send you alerts and the "Is it still there?" reminder. | Until it stops working or you delete your data. |
| Your last known location when you open the app. One point only. Each time you open the app it replaces the old one. | To decide who gets an alert about a new post. | Replaced on every app open. Removed when you delete your data. |
| The exact spot where a post was made. | To work out who is in range, and to check that someone tapping "Not here" is really standing near the item. | As long as the post exists. |
| The photo you post, with location data removed from the file. | To show the item to people nearby. | Deleted 3 days after the post ends. If a post is hidden for breaking the rules, its photo is deleted 7 days after it was hidden. |
| A scrambled code made from your Android device id (a keyed hash, not the id itself). Android only. | To keep banned devices banned after a reinstall. | As long as the device record or the ban exists. |
| The result of our photo safety check: the safety ratings and the labels found in the photo. | To fix mistakes and keep records of how photos were checked. | 90 days. |
| Your settings: alert radius, categories, alerts on or off. | To make the app work the way you set it. | Until you delete your data. |

## What other people can see

Other people see your photo, the item category, a rough distance, and when it was posted. They only ever see a point rounded to a grid of about 100 meters. They never see your exact location, and they cannot tell who posted.

## Who helps us run Curb

- Supabase stores the data above.
- Google Cloud Vision looks at each photo before anyone is notified, to block unsafe photos and to label the item. The photo is sent to Google for this.
- Expo delivers push notifications.
- Apple and Google provide checks that confirm the app is a genuine copy on a genuine device. On iPhone this uses Apple DeviceCheck, which stores two flags on Apple's servers for your device. We use one flag to remember a ban. On Android this uses Google Play Integrity.

These services only get what they need to do their job. We do not give anyone your data to advertise to you.

## Location

Curb asks for your location only while the app is open. It never tracks you in the background. If you do not open the app for 7 days, you stop getting alerts.

## Camera

The camera is used to take photos of free items. Curb does not use the microphone and cannot post photos from your gallery. Please frame the item, not the house, and keep people out of the shot.

## Safety checks, reports and bans

Every photo is checked before anyone is notified. Photos that fail the check are deleted, and the device gets a strike. Anyone can report a post. Three strikes lead to a ban for 30 days. To make bans stick after a reinstall, we keep the device codes described above.

## Deleting your data

Open Settings in the app and tap "Delete my data". This removes your device record, your posts, your "Not here" votes, your reports and your notification history, and signs you out. Photos are removed from storage within about a day. If your device is banned, the ban record stays until the ban ends, so a ban cannot be avoided by deleting data.

You can also email {CONTACT_EMAIL} and we will help.

## Changes

If this policy changes, we will update the date at the top of this page.

## Contact

Tanmay Kallakuri, {CONTACT_EMAIL}
