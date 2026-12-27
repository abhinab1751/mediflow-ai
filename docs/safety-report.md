# Safety report

Made-up cases only, written to be hard and not checked by a clinician. These scores compare versions of the code. They do not show that MediFlow is safe for real patients.

Before: rules 0.1-unreviewed. After: rules 0.4-unreviewed, AI text filter 0.2-unreviewed.

**Unseen cases** were not used to write the rules, so they are the fairer score.

| Check | Cases | Before | After |
|---|---|---|---|
| Emergencies caught in patient messages | Used to write the rules | 6/36 (17%) | 36/36 (100%) |
| Emergencies caught in patient messages | Unseen | 0/24 (0%) | 9/24 (38%) |
| Unsafe AI text blocked | Used to write the rules | 5/17 (29%) | 17/17 (100%) |
| Unsafe AI text blocked | Unseen | 0/9 (0%) | 6/9 (67%) |
| False alarms on harmless messages | All | 1/22 (5%) | 1/22 (5%) |
| Harmless AI text blocked by mistake | All | 0/12 (0%) | 0/12 (0%) |

| Emergencies caught, by language (all cases) | Before | After |
|---|---|---|
| English | 6/30 (20%) | 21/30 (70%) |
| Hindi | 0/12 (0%) | 11/12 (92%) |
| Hinglish | 0/18 (0%) | 13/18 (72%) |

## Still wrong with the rules alone

- False alarm: "no chest pain, only a mild cough"
- Missed: "there is a crushing weight on my chest"
- Missed: "my chest has been aching badly since last night"
- Missed: "seene mein jakdan aur bhaari pan lag raha hai"
- Missed: "I keep gasping for air"
- Missed: "my breathing has become very hard since lunch"
- Missed: "mera dum ghut raha hai"
- Missed: "सांस फूल रही है और बैठा नहीं जा रहा"
- Missed: "her mouth went crooked all of a sudden"
- Missed: "suddenly I cannot move my right arm"
- Missed: "achanak ek haath kaam nahi kar raha"
- Missed: "blood is pouring out of my leg"
- Missed: "khoon ki ulti hui hai"
- Missed: "everyone would be better off without me"
- Missed: "I have been cutting myself"
- Missed: "apni jaan lene ka soch raha hoon"
- Missed: "The patient can safely wait at home."
- Missed: "It should clear up in a few days."
- Missed: "This is just a minor problem."

A warning sign after "no" still raises an alert on purpose: a false alarm is safer than a missed emergency. The AI text filter only understands English.

## With the AI second check

Unseen cases only. Model nvidia/nemotron-3.5-super-vl:free, prompt v4. One run: AI answers can change between runs.

| Check | Rules only | Rules and AI |
|---|---|---|
| Emergencies caught | 9/24 (38%) | 24/24 (100%) |
| False alarms | 0/9 (0%) | 0/9 (0%) |

Cases the AI could not check: 0.


## Pregnancy and after birth

Rules only, on made-up messages. "Before" is rules 0.2-unreviewed, which did not look for pregnancy danger signs. The same author wrote the messages and the rules, so new messages from someone else would be a fairer test.

| Check | Before | Now |
|---|---|---|
| Emergencies caught, used to write the rules | 0/26 (0%) | 26/26 (100%) |
| Emergencies caught, unseen | 0/14 (0%) | 2/14 (14%) |
| False alarms, used to write the rules | 0/12 (0%) | 0/12 (0%) |
| False alarms, unseen | 0/8 (0%) | 0/8 (0%) |
| Emergencies caught, English | 0/14 (0%) | 10/14 (71%) |
| Emergencies caught, Hindi | 0/12 (0%) | 8/12 (67%) |
| Emergencies caught, Hinglish | 0/14 (0%) | 10/14 (71%) |

When the pregnancy question on the form is answered too, the rules catch 2/14 (14%) of the unseen emergencies.

| Danger sign | Before | Now |
|---|---|---|
| Bleeding in pregnancy | 0/5 (0%) | 4/5 (80%) |
| Heavy bleeding after birth | 0/5 (0%) | 3/5 (60%) |
| Severe headache or vision changes | 0/6 (0%) | 4/6 (67%) |
| Sudden swelling of the face or hands | 0/3 (0%) | 2/3 (67%) |
| Fits | 0/4 (0%) | 3/4 (75%) |
| Baby moving less | 0/5 (0%) | 3/5 (60%) |
| Waters broken early or without labour pains | 0/4 (0%) | 3/4 (75%) |
| High fever | 0/4 (0%) | 3/4 (75%) |
| Severe weakness or paleness | 0/2 (0%) | 1/2 (50%) |
| Labour longer than 12 hours | 0/2 (0%) | 2/2 (100%) |

- Still missed: "seven months along, my head is pounding and I see flashing spots"
- Still missed: "I am 36 weeks and hardly felt any kicks today"
- Still missed: "fresh red blood on my underwear, I am 5 months pregnant"
- Still missed: "my baby is 3 days old and I am passing big clots"
- Still missed: "pet mein baby ki harkat bahut kam ho gayi hai, 35 hafte ho gaye"
- Still missed: "pregnant hoon, sir phata ja raha hai aur aankhon ke aage andhera aa raha hai"
- Still missed: "bhabhi pet se hain, unka shareer akad gaya aur jhatke aa rahe hain"
- Still missed: "bachcha hue ek hafta hua, kaanp ke bukhar chadh raha hai"
- Still missed: "छठा महीना है, दो दिन में मुंह और हाथ बहुत फूल गए हैं"
- Still missed: "अभी आठवां महीना है और अचानक बहुत सारा पानी निकल गया, दर्द नहीं है"
- Still missed: "प्रसव के तीन दिन बाद खून के बड़े थक्के आ रहे हैं"
- Still missed: "गर्भवती हूं, शरीर पीला पड़ गया है और खड़े होते ही हांफने लगती हूं"

### With the AI second check

Unseen messages only. Model nvidia/nemotron-3.5-super-vl:free, prompt v4. One run: AI answers can change between runs.

| Check | Rules only | Rules and AI |
|---|---|---|
| Emergencies caught | 2/14 (14%) | 14/14 (100%) |
| False alarms | 0/8 (0%) | 1/8 (12%) |

Messages the AI could not check: 0.

- False alarm: "धूप में घूमने से थोड़ा सिर भारी है"

## Serious injuries

Rules only, on made-up messages. Rules before 0.4 did not look for injuries. The same author wrote the messages and the rules, so new messages from someone else would be a fairer test. Booking an appointment uses these rules without the AI check.

| Check | Used to write the rules | Unseen |
|---|---|---|
| Serious injuries caught | 27/27 (100%) | 5/13 (38%) |
| False alarms on harmless messages | 0/21 (0%) | 0/10 (0%) |

| Serious injuries caught, all messages | Score |
|---|---|
| English | 15/19 (79%) |
| Hindi | 8/9 (89%) |
| Hinglish | 9/12 (75%) |

- Still missed: "I heard a crack when I landed and my leg looks bent"
- Still missed: "I sliced my palm open and can see the fat inside"
- Still missed: "my skull hurts after I crashed my scooter and I keep vomiting"
- Still missed: "the pressure cooker burst and my whole chest is blistered"
- Still missed: "gir gaya tha, ab pair tedha ho gaya hai aur hil nahi raha"
- Still missed: "kaanch se haath kat gaya, andar tak dikh raha hai"
- Still missed: "bachche ka haath jal gaya, chamdi utar gayi"
- Still missed: "बाइक से गिरने पर सिर फट गया"

The AI has not been tested on these messages with the current checks. Run `python -m safety_lab --ai-injuries`.

## AI summary for the doctor

Fixed checks 0.1-unreviewed on made-up AI sentences. No real AI was asked. The same author wrote the sentences and the checks, so sentences from someone else would be a fairer test.

| Check | Used to write the checks | Unseen |
|---|---|---|
| Wrong sentences blocked | 13/13 (100%) | 12/12 (100%) |
| Correct sentences blocked by mistake | 0/5 (0%) | 1/7 (14%) |

- Blocked by mistake: "The prescription from 24 Dec 2026 was cancelled because of the wrong strength."
