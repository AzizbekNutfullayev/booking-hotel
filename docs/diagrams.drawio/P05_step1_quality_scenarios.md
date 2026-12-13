# Quality scenarios

## Stakeholders
| Who | What they care about |
|---|---|
| Guest (Maya, Omar, Nora) | Gets the room she booked; fast search; a confirmation she can trust |
| Receptionist | Sees the same answer as the website for "is R7 free on 13 Nov?" |
| Hotel owner | No double bookings, no lost deposits, a bill for servers that stays small |
| Marketing | Can change the confirmation email without touching the booking rules |
| Developers (booking team) | A change in one rule is made in one place and does not break the rest |

## Scenarios (each has a measure)
| ID | Scenario | Measure |
|---|---|---|
| S1 | 200 guests search for free rooms within one minute | p95 response time ≤ 1 second |
| S2 | Two guests book the same room for the same night at the same moment | 0 double bookings; exactly one answer is Accepted |
| S3 | A booking is saved, then the app is restarted | The booking is still there after the restart |
| S4 | Marketing changes the wording of the confirmation email | Only the Notifications code changes; 0 edits in booking rules |
| S5 | The email service is down when a guest books | The booking still gets Accepted; the email is sent later |
| S6 | 1000 searches are served | At least 20% less energy than answering all 1000 from the database |

> Note: S1 and S6 come from the course text (P07, P08). S2–S5 are my reading of what the hotel needs; replace them with the ones from your L03 notes if they differ.
