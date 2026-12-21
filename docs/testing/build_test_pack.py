import csv, json, statistics
from pathlib import Path
from collections import Counter
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import CellIsRule
from openpyxl.utils import get_column_letter
OUT=Path('docs/testing')
cases=[]
budgets={
 'UI':(0.2,'Tap/click to visible feedback; exclude typing and OS dialogs.'),
 'PAGE':(3,'Navigation to usable content; record cold first visit separately.'),
 'READ':(2,'Refresh/filter action to correct visible data.'),
 'SAVE':(3,'Submit to confirmed saved state; reload to verify persistence.'),
 'SYNC':(3,'Sender confirmation to update on the other online device.'),
 'POLL':(12,'Sender confirmation to update on receiver; allows the 10-second staff poll.'),
 'DM':(10,'Send to visible recipient message/unread state; allows messaging polls.'),
 'UPLOAD':(20,'Choose/submit 10 MB file to completed upload at >=10 Mbps upload speed.'),
 'SMALLFILE':(5,'Submit 1 MB image/document to completed upload/download.'),
 'DOC':(10,'Open/export fixed 10-page, 1 MB document to usable editor/file.'),
 'PAY':(10,'Submit/return after payment provider action to app confirmation; exclude human entry.'),
 'WEBHOOK':(30,'Provider confirms test payment to app final state; include background processing.'),
 'EMAIL':(120,'Request code/invite to arrival in the controlled test inbox, including spam.'),
 'RECOVER':(15,'Restore network/service to usable state after retry.'),
 'EXPORT':(10,'Request report to complete file for <=1000 test rows.'),
 'SEARCH':(3,'Final typed character/filter apply to stable matching results.'),
 'EXTERNAL':(10,'Click to usable provider page; record app and provider delay separately.'),
}
def group(area,prefix,lead,partner,route,setup,rows,scope='Release feature: verify target build'):
 for line in rows.strip().splitlines():
  parts=line.split('|'); title,steps,expected,budget=parts[:4]
  priority=parts[4] if len(parts)>4 else 'P1'
  specific_scope=parts[5] if len(parts)>5 else scope
  n=sum(c['Area']==area for c in cases)+1
  cases.append({'ID':f'{prefix}-{n:02}','Area':area,'Scenario':title,'Lead':lead,'Partner':partner,'Priority':priority,'Route / source':route,'Setup':setup,'Steps':steps,'Expected result':expected,'Timer':budgets[budget][1],'Target seconds':budgets[budget][0],'Availability':specific_scope})
group('Shared smoke','SM','All','All','Web main routes; native equivalents','Each tester: fresh session, controlled account, target build recorded.', '''
Home and navigation|Open home; use each primary tab and More; return with Back.|No blank screen, dead link or overlapping navigation; selected tab matches route.|PAGE|P0
Sign in and stay signed in|Sign in with your assigned account; reload; reopen app.|Correct account stays signed in; private data belongs only to that account.|SAVE|P0
Logout isolation|Log out; use Back; reopen a protected page.|Private content is cleared; protected page requires sign-in.|SAVE|P0
Search and detail|Search QA-RUN goods; open a result; return to results.|Matching results and the correct listing detail appear; no stale unrelated result.|SEARCH|P0
Responsive navigation|Repeat home, listing, cart and settings at 390px and desktop width.|All actions remain reachable; no horizontal clipping or hidden submit button.|PAGE
Persist an edit|Update your test bio; save; reload and check from another account.|Saved text persists and is visible according to privacy settings.|SAVE
Empty and error states|Open an empty saved list; temporarily go offline; retry after reconnecting.|Helpful empty/error state; retry works; no fake successful save.|RECOVER
Five concurrent users|All five open Explore, Dashboard and permitted workspace at once; refresh once.|Every authorized session loads; no 500 errors, mixed accounts or stalled requests.|PAGE|P0
Basic accessibility|Use keyboard to reach navigation, form fields and submit; zoom to 200%.|Visible focus, readable labels, usable layout and no keyboard trap.|UI
Daily regression evidence|Re-run login, listing detail, messages and sign-out on the recorded build.|Record actual results, timing and evidence; never copy a prior build's pass.|PAGE|P0
''')
group('Accounts and onboarding','AUTH','T5','T3','/register /login /verify-code /forgot-password /onboarding','Use five unique controlled inboxes; never share passwords. Invalid and unverified fixtures available.', '''
Valid registration|Register a unique QA username, valid email and strong matching password; accept terms.|One account is created; verification instructions appear; no early authenticated access before the documented flow.|SAVE|P0
Field validation|Try empty name, malformed email, weak password and mismatched confirmation one at a time.|Specific field errors; no account created and no lost valid fields.|UI
Username collision|Check an existing username and a fresh username; submit a duplicate email.|Unavailable username/duplicate account rejected; no overwritten account.|SAVE
Email verification|Request a code; enter the correct code; reload account page.|Email arrives and correct code verifies the assigned account once.|EMAIL|P0
Wrong or expired verification|Enter a wrong code; use expired fixture; request replacement then use it.|Wrong/expired code rejected; replacement succeeds; no verification from invalid code.|SAVE
Resend cooldown|Request code twice immediately, then after displayed cooldown.|Cooldown enforced; understandable response; no duplicate uncontrolled sends.|SAVE
Valid password login|Log in with the verified test credentials.|One session starts and correct landing page/profile appears.|SAVE|P0
Invalid credentials|Use correct email with wrong password and an unknown email.|Safe sign-in error; no session and no unrelated account details.|SAVE
Session renewal|Keep session open until normal expiry in staging; perform an authorized action.|Session renews or cleanly requests login; no repeated refresh loop or lost action state.|SAVE|P0
Password reset|Request reset; open email; set a new strong password; log in.|Reset arrives; new password works; old password fails.|EMAIL|P0
Reset link reuse|Use an expired or previously consumed reset link through normal reset UI.|Clear invalid/expired message; password unchanged.|SAVE
Google sign-in|Use configured test Google account; cancel once, then approve.|Cancel returns safely; approval signs into the right account without duplicate profile.|EXTERNAL|P0|Conditional: configured Google OAuth
Facebook sign-in|Use configured test Facebook account; deny then approve permissions.|Denial does not break login; approval maps correct account.|EXTERNAL|P1|Conditional: configured Facebook OAuth
Onboarding completion|Complete profile/city choices; finish; reload and revisit onboarding.|Selections persist; completed user is not trapped in onboarding.|SAVE
Protected deep link|Signed out, open /team or a protected order link; sign in.|Return to allowed destination or clear access denial; no public exposure.|SAVE|P0
CAPTCHA behavior|On staging with CAPTCHA enabled, submit without completion then with valid completion.|Required verification enforced; expired challenge can be retried.|SAVE|P1|Conditional: configured Turnstile
''')
group('Profile and settings','PRO','T5','T4','/profile/:id /settings /payouts','Editable test profile; public/private pair; small JPG and PNG.', '''
Profile fields|Change display name, bio, city and website; save and reload.|Correct values persist and display consistently on profile and posts.|SAVE
Avatar and banner|Upload JPG; crop; save; check profile from another account.|Correct crop and orientation; durable image after reload.|SMALLFILE
Invalid profile media|Try unsupported file, empty file and file over displayed limit.|Validation explains the limit; previous avatar/banner remains.|SAVE
Theme persistence|Choose Light, Dark and System; reload; change device theme.|Choice persists; System follows device; text remains readable.|UI
Private profile|Make T4 private; inspect as nonfollower T5; request follow.|Private content stays hidden until approved; request status is accurate.|SAVE|P0
Last-seen and read receipts|Disable last-seen/read receipts; exchange messages with T3.|Other user sees only allowed presence/read information.|DM
Blocked accounts|Block T3; inspect blocked list; attempt contact; unblock.|Block takes effect across contact surfaces; unblock restores allowed interaction.|SAVE|P0
Seller identity details|Enter valid business/private seller details then invalid required fields.|Correct seller identity persists; missing required details block relevant selling actions.|SAVE
Bank connection|Open payout setup; cancel; return and complete provider test onboarding.|Safe return; connection status reflects provider state, not just redirect success.|EXTERNAL|P0|Test payment environment only
Legal and support links|Open Terms, Privacy and support from desktop/mobile.|Pages and contact links work; no placeholder or contradictory contact details.|PAGE
Privacy choices|Change optional support/diagnostic consent; reload and inspect enabled controls.|Choices persist; optional services follow consent without breaking core app.|SAVE|P1|Local changes: verify deployment before testing
Language selection|Switch English/Polish and another offered language; inspect forms and errors.|Labels translate consistently; user content is unchanged; unsupported translations fall back clearly.|PAGE|P1|Local changes: verify deployment before testing
''')
group('Discovery and search','DISC','T3','T5','/explore /explore/listings /explore/shops /explore/creators /leaderboard','Seed listings in all nine categories, two cities, free/paid ranges and a sold-out item.', '''
Explore collections|Open each View all collection from Explore.|Listings, shops and creators show the correct collection and return path.|PAGE
Category filter|Select each of nine categories; clear filter.|Only the chosen category appears; clearing restores the full collection.|SEARCH
Combined filters|Combine city, price, condition and offered sort; change one filter.|Results satisfy all active filters; sorting and counts remain consistent.|SEARCH
Text search|Search exact QA title, partial title, mixed case and no-match text.|Relevant results for valid searches; clear no-results state for missing term.|SEARCH
Location permissions|Allow location then deny it in a clean browser context.|Distance/location works when allowed; manual location fallback works when denied.|PAGE
Saved listings|Save two listings; unsave one; reload Saved.|Only saved listing remains; saved state does not leak to another account.|SAVE
Pagination and scrolling|Scroll/load more through >=40 seeded results; return from detail.|No duplicates or missing pages; filters remain applied.|READ
Global search|Search people, listings and shops using the global search box.|Each result type opens the correct item; close/reopen does not show stale query.|SEARCH
Stale listing link|Open a removed test listing or missing ID.|Friendly unavailable/not-found page; no blank screen or leaked internal error.|PAGE
Leaderboard metrics|Switch supported metric/window; compare with seeded completed sales and profiles.|Correct ranking/window and profile links; empty state for no data; no fabricated earnings.|READ
''')
group('Create and manage listings','LIST','T2','T3','/create /listing/:id /dashboard','Verified seller with required entitlement and payout setup; QA-RUN prefix; nine category fixtures.', '''
Goods listing|Choose Goods & Products; enter title, price, condition, delivery and photos; publish.|Listing stores correct category, price, image order and delivery choices.|SAVE|P0
Fashion listing|Publish Fashion & Clothing with size and condition; inspect detail.|Size/condition visible; product purchase flow offered.|SAVE
Food listing|Publish Food & Catering with quantity/pricing and delivery details.|Food category and ordering information persist accurately.|SAVE
Beauty appointment listing|Publish Hair & Beauty with service duration/location and price.|Service details shown; appointment/service flow offered, not physical shipping fields.|SAVE
Skill listing|Publish Skills & Services with scope, price and location/remote details.|Correct service category and enquiry/booking action.|SAVE
Event listing|Publish Events & Entertainment with future time, venue and capacity.|Event data and ticket purchase action persist with correct timezone.|SAVE|P0
Luggage listing|Publish Luggage Space with route, trip date, kilograms and price per kg.|Route/date/capacity/unit price persist; purchase total uses requested kilograms.|SAVE
Rental listing|Publish Rooms & Rentals with monthly rent, deposit and fees.|Separate rent/deposit/fees shown; rental enquiry action available.|SAVE
Document category selection|Select Documents & files; attach valid PDF/DOCX; fill price/details; publish.|Category is selectable; filename shown; saved listing retains private document reference.|UPLOAD|P0
Required and numeric validation|Submit missing title, negative price, zero/invalid capacity and past event date.|Invalid fields rejected clearly; valid draft fields preserved.|SAVE
Photo gallery|Upload several photos; reorder/remove one; publish and reopen.|Cover and remaining media order match preview; removed image is absent.|UPLOAD
AI description|Generate from entered title/details; review, edit and save text.|Useful editable result or clear service error; user's draft is not overwritten silently.|EXTERNAL|P1|Conditional: AI service configured
Edit and ownership|Edit your listing; try opening another seller's edit route via normal link.|Own edits persist; nonowner editing is denied.|SAVE|P0
Delete or close listing|Remove an unused QA listing; refresh search/detail.|Removed listing cannot be bought; existing order history remains intact.|SAVE
Selling entitlement|Try publishing from ineligible buyer and unverified seller, then eligible seller.|Clear eligibility/verification prompt; paid/verified status checked server-side.|SAVE|P0
''')
group('Checkout and orders','ORDER','T3','T2','/checkout /checkout/confirmation /dashboard; bookings API','Staging Stripe test mode; product 100 PLN, delivery 10 PLN, current disclosed fee; test buyer/seller.', '''
Cart add/update/remove|Add goods and fashion; change quantity; remove one; reload.|Items/quantities persist; totals recalculate correctly; no duplicate cart line.|UI|P0
Multiple sellers and currency|Add items from two sellers; try mixed currencies if offered.|Seller grouping is correct; currency limitation explained; no silently mixed total.|SAVE
Final price breakdown|Checkout 100 PLN item plus 10 PLN delivery; compare disclosed protection fee and total.|Each amount matches current fee rules; delivery is not charged a percentage fee twice.|SAVE|P0
Customer and delivery form|Leave required delivery fields blank; enter valid test address/contact.|Validation is specific; seller receives required delivery details after order confirmation.|SAVE
Successful payment|Pay using provider test-success method; return to confirmation.|Exactly one paid order with correct seller, items, total and next step.|WEBHOOK|P0
Declined payment|Use provider documented decline scenario; retry successfully.|Decline is actionable; no false paid order; retry creates no duplicate charge/order.|PAY|P0
Cancelled checkout|Cancel at provider; return to cart/order.|Order remains unpaid/cancelled as appropriate; cart can be recovered.|PAY|P0
Repeated submit and reload|Double-tap Pay once; refresh provider return/confirmation.|No duplicate order, stock deduction, ticket or charge.|WEBHOOK|P0
Delayed payment confirmation|Use delayed webhook fixture; return before event arrives; wait.|Pending state shown first; final paid state arrives without user repurchase.|WEBHOOK|P0
Seller acceptance and counteroffer|Buyer makes supported offer; seller counters; buyer accepts.|Both see same negotiated amount/status; stale counteroffer cannot overwrite newer one.|POLL
Seller order notification|Place test paid order; seller opens pending sales and order detail.|Order appears once with correct contact and items; no unrelated customer data.|POLL|P0
Fulfilment and tracking|Seller adds courier/tracking or marks supported pickup/delivery state.|Buyer sees correct tracking and status; invalid transitions rejected.|SAVE
Confirm receipt|Buyer confirms receipt of completed test delivery; reload both dashboards.|Receipt state persists; payout eligibility updates once under current hold rules.|WEBHOOK|P0
Cancellation rules|Cancel eligible unpaid order; attempt to cancel completed/refunded fixture.|Allowed cancellation persists; forbidden cancellation gives clear reason.|SAVE
Order privacy|T5 opens T3's order/confirmation/document URL normally.|Unrelated user gets denial; contact, payment and documents stay private.|READ|P0
Inventory race|T3 and T4 simultaneously buy the last unit in test mode.|At most one successful reservation/payment; loser sees sold-out/refund recovery, never negative stock.|WEBHOOK|P0
Refund result|Admin refunds designated test order; buyer/seller refresh.|Provider and app amounts/status agree; no duplicate refund on retry.|WEBHOOK|P0
Order history filters|Inspect purchases, sales, pending and completed tabs; reload.|Correct orders and counts in each tab; navigation retains selected context.|READ
Reviews|Complete an eligible order; submit rating/text; attempt duplicate and unrelated review.|One eligible review persists with correct seller; duplicate/unrelated review denied.|SAVE
''')
group('Shops and appointments','SHOP','T2','T3','/shop/:id; ShopManager; /dashboard','Owned test shop, second nonowner account, three products and a service with future slots.', '''
Create and edit shop|Create shop with name/slug/address; edit hours, description, banner and logo.|Unique shop and all settings persist; public page uses correct branding/address.|SAVE
Shop search and categories|Find shop in Explore; filter its catalog by offered category/search.|Correct shop/products shown; empty result can be reset.|SEARCH
Products and variants|Add product with price, stock and supported options; edit it.|Option prices and stock persist; unavailable variant cannot be ordered.|SAVE
Stock controls|Set stock to zero; test in-stock filter and buy action; replenish.|Sold-out product cannot be checked out; replenishment restores availability.|SAVE|P0
Shop announcements|Post announcement as owner; inspect as buyer; delete own announcement.|Announcement appears once and removal persists; nonowner cannot manage it.|SAVE
Product checkout|Order two shop products in test mode; inspect buyer and seller records.|Correct product totals, customer details and exactly one order.|WEBHOOK|P0
Product negotiation|Propose price; seller counters; buyer accepts and checks out.|Only accepted price used; rejected/outdated offer cannot purchase at wrong amount.|POLL
Shop fulfilment|Seller updates eligible order to fulfilled; buyer confirms receipt.|Matching statuses on both accounts; payout waits for required confirmation/hold.|SAVE
Create service and slots|Create service; add two future nonoverlapping slots; remove an unused slot.|Correct service/slots shown in local timezone; removed slot unavailable.|SAVE
Book appointment|T3 books available slot; view seller schedule and buyer appointments.|Single appointment with correct service/time/contact; slot becomes unavailable.|SAVE|P0
Appointment race|T3 and T4 book the same final slot together.|Only one booking succeeds; other receives clear conflict and refreshed choices.|SAVE|P0
Cancel and complete appointment|Cancel eligible appointment then book another; seller completes it.|State transitions persist; no silent double booking or invalid cancellation.|SAVE
Shop permissions|As T5 attempt shop-management and another buyer's order links.|Private management/order details denied without affecting public catalog.|READ|P0
Digital shop product|On build containing digital-shop changes, upload private file and complete test purchase.|Paid buyer receives authorized download; public/unpaid user cannot access file.|UPLOAD|P0|Local changes: digital-shop feature is separate from document listings
''')
group('Private documents','DOC','T3','T2','/documents; /listing/:id; DocumentController','Valid 1 MB PDF (10 pages), DOCX, corrupt file, 11 MB file; paid/unpaid buyer and seller.', '''
Storage readiness|Upload a valid private document through Add listing and a staff shared file.|Upload succeeds; no storage-not-configured message; files remain private.|SMALLFILE|P0
PDF import and edit|Open local PDF; inspect pages; use offered text/annotation tools; export PDF.|Page content/layout preserved within supported editor features; exported PDF opens.|DOC|P0
DOCX import and export|Open DOCX; edit text, paragraphs and supported formatting; export/reopen.|Text and supported formatting persist without corrupt file.|DOC|P0
File validation|Try empty, corrupt, unsupported executable and PDF over 10 MB.|Clear rejection without upload/public listing; editor remains usable.|SAVE
New local document|Create blank document; type QA text; export and reopen.|Document contains entered text; download filename/type correct.|DOC
Purchase gate|Open document listing as unpaid buyer; pay test order; open purchased document.|Private content blocked before payment and available after confirmed payment.|WEBHOOK|P0
Buyer/seller live editing|Paid buyer and seller open same purchased document; edit different paragraphs simultaneously.|Both converge to same text without losing either edit.|SYNC|P0
Saved collaboration|Edit purchased document; close both tabs; reopen from order.|Last saved changes return; status accurately distinguishes pending and saved.|DOC|P0
Separate order isolation|Open two different purchases of the same template; edit only one.|No changes leak to the other buyer/order; original template remains correct.|READ|P0
Offline editing recovery|Disconnect during supported edit; reconnect; inspect save state and reopen.|Unsaved state is explicit; recovery preserves supported edits or offers export; no false saved claim.|RECOVER
Document download privacy|Use normal UI as unrelated T5 and signed-out visitor; open purchased document link.|No private document bytes or usable download link exposed.|READ|P0
Expired download link|Get a private download link; test after its configured expiry; request a fresh one.|Expired link denied; fresh authorized download works.|READ|P0
''')
group('Events and tickets','EVT','T2','T3,T4','/tickets /tickets/:id /events/:listingId/door','Future test event with capacity 2; organizer T2; buyers T3/T4; provider test mode.', '''
Ticket purchase and wallet|Buy one test event ticket; open Tickets and ticket detail.|Paid ticket appears once with correct event, holder and QR.|WEBHOOK|P0
Valid door scan|Organizer scans T3 ticket at correct event.|Single admission recorded and confirmation shown.|READ|P0
Duplicate and wrong-event scan|Scan used ticket again; scan ticket at a different event.|Clear already-used/wrong-event denial; no extra admission.|READ|P0
Camera denied and manual entry|Deny camera; use offered manual ticket-code entry.|Manual check works without camera; no blank camera screen.|SAVE
Door permissions|T5 opens door link for event they do not organize.|Door list and admission controls denied.|READ|P0
Capacity and cancellation|Sell last ticket; try another purchase; inspect cancelled/refunded ticket fixture.|Capacity never oversold; invalidated ticket cannot admit.|WEBHOOK|P0
Guest list refresh|Admit holder on one organizer device; refresh another authorized door view.|Guest list/count reflects one admission without duplicate holder.|POLL
''')
group('Rentals and luggage','SPEC','T3','T2','Rental/Luggage listing details and booking forms','Rental with full costs/viewing slots; luggage trip capacity 10 kg at 20 PLN/kg.', '''
Rental cost visibility|Open rental and compare monthly rent, deposit and extra costs.|Each cost is labelled separately; contact/enquiry does not silently charge rent.|PAGE
Rental viewing request|Request available viewing time; seller accepts; buyer checks details.|Correct property, time and confirmation state on both accounts.|POLL
Viewing conflict|Request an unavailable/past viewing slot via normal UI.|Invalid slot blocked; valid alternatives remain selectable.|SAVE
Luggage weight calculation|Request 2 kg at 20 PLN/kg; inspect final offer/order before test payment.|Base amount is 40 PLN before disclosed extra fees; correct trip/date shown.|SAVE
Luggage capacity validation|Try zero, negative and more than 10 kg, then valid weight.|Invalid weights rejected; remaining capacity cannot become negative.|SAVE|P0
Trip handoff details|Agree collection/destination in booking messages; reload booking.|Correct route and participant conversation retained; unrelated users cannot view.|POLL
''')
group('Swap and Top','SWAP','T3','T2','/swaps /listing/:id','Two eligible owned goods; test top-up payments; distinct buyer/seller accounts.', '''
Create swap offer|Offer owned item/photo plus supported top-up against T2 listing.|Incoming/outgoing offer has correct items, money and owner.|SAVE
Accept swap|T2 accepts; both inspect agreement and next steps.|One agreement; consistent accepted state; only participants can act.|POLL|P0
Decline and withdraw|Decline one offer; withdraw another before acceptance.|Correct final states on both accounts; withdrawn offer cannot later be accepted.|SAVE
Swap payment and receipt|Complete required test top-up; each participant confirms receipt with required proof.|Payment and receipt tracked per side; no premature completion or duplicate payout.|WEBHOOK|P0
Swap chain suggestions|Open available swap-chain suggestions and follow item links.|Valid available items and owners shown; empty state if no chain exists.|READ
Swap ownership rules|T5 tries participant-only receipt/action page; seller tries own listing as target.|Unauthorized/self-dealing action denied; no altered agreement.|SAVE|P0
''')
group('Feed and communities','SOC','T4','T3','/feed /profile/:id; CommunityPanel','Two public accounts, one private account and a QA community; JPG/video fixtures.', '''
Text post|Publish QA text with line breaks; reload feed/profile.|Post appears once with correct author, formatting and timestamp.|SAVE
Photo and video post|Publish supported image/video; browse gallery and play media.|Media loads in order, preserves orientation and uses working playback controls.|UPLOAD
Edit and delete post|Edit your caption, replace supported photo, then delete test post.|Edits persist; deletion removes it from feed/profile without affecting others.|SAVE
Likes isolation|T3 likes a post; T4 reloads without liking; T3 unlikes.|Correct count; T4 is not shown as having liked T3's action.|SAVE|P0
Save and unsave post|T3 saves a post; T4 opens own saved list; T3 unsaves.|Saved list is account-specific and updates correctly.|SAVE|P0
Comments and replies|Add comment, nested reply and supported reaction; reload thread.|Correct thread order, author and counts; no duplicate posting.|SAVE
Repost and quote|Repost with comment; open original; undo repost.|Original attribution preserved; undo removes only your repost.|SAVE
Following feed|Follow T2; compare All/Following; unfollow.|Following feed reflects relationship and does not expose private content.|READ
Create community|Create QA community with description/city/image; open detail.|Community is discoverable with correct owner and details.|SAVE
Join and leave community|T3 joins; views members; posts if permitted; leaves.|Membership/count and posting permissions update correctly.|SAVE
Community deletion permissions|T5 attempts management; owner removes disposable QA community.|Nonowner denied; owner removal handled without broken feed links.|SAVE
Post reporting|Report controlled post with reason; inspect acknowledgment.|One report accepted; reported content is not falsely marked already removed.|SAVE
Infinite scrolling and refresh|Scroll 50 posts, refresh and return from a profile.|No repeated posts or account-state leakage; scroll/refresh remain usable.|READ
Private follow approval|T3 requests follow of private T4; T4 approves then removes follower.|Content access follows approval/removal accurately.|POLL|P0
Blocked-user feed|Block a test account; inspect its posts, profile and contact actions.|Visibility/contact follow product block rules; no hidden personal details exposed.|READ|P0
''')
group('Stories','STORY','T4','T3','Story tray / StoryViewer','Test image and short video; story with short expiry fixture in staging.', '''
Publish image/video story|Create supported story; open from another account.|Story loads with correct author and media; upload failure is clear.|UPLOAD
Playback navigation|Tap next/back, pause video and dismiss/reopen viewer.|Controls work without accidental navigation or continuing hidden audio.|UI
View and like counts|T3 views and likes; T4 checks own viewers; T3 repeats view.|Counts follow deduplication rules; viewer details only visible to authorized owner.|POLL
Audience privacy|Publish restricted story; inspect as allowed T3 and excluded T5.|Only permitted audience can view story and reply.|READ|P0
Delete and expire story|Delete test story; separately use expired-story fixture.|Deleted/expired story disappears; direct opening is unavailable.|READ
Story reply|Reply from viewer; open resulting conversation on both sides.|Reply reaches correct author/conversation with story context.|DM
''')
group('Messaging and notifications','MSG','T4','T3','/dm /messages/:bookingId /notifications/:id','Two online test users; one order chat; unrelated T5; controlled media files.', '''
Direct text messages|T3 sends unique text; T4 replies; reload both threads.|Exactly one copy per message; correct sender/order and persistent history.|DM|P0
Order-specific chat|Open order chat as buyer/seller; send message and reopen.|Messages remain attached to correct order; third party cannot view.|DM|P0
Conversation switching|Switch quickly between two threads while messages arrive.|No message from one thread appears in another; unread counts stay correct.|DM|P0
Photo and file sharing|Send supported attachment; recipient previews/downloads it.|Correct file and name; unauthorized account cannot download private attachment.|UPLOAD|P0
Voice recording|Grant mic; record, cancel one draft, record and send another.|Cancelled draft not sent; sent audio plays with correct duration.|SMALLFILE|P1|Verify voice recorder availability in target build
Mic/camera denied|Deny recording/media permissions; try text fallback.|Clear permission message; text messaging still works.|UI
Reactions and stickers|Send an offered sticker/reaction and reload.|Correct recipient/context; unsupported content does not crash thread.|SAVE
Search and saved messages|Use offered conversation/message search and save/bookmark controls.|Results stay within authorized conversations; saved item reopens correct message.|SEARCH
Unread and read states|Send while recipient elsewhere; open thread; change read-receipt preference.|Unread clears correctly; read receipt obeys privacy setting.|DM
Offer through chat|Use supported trade/price-offer action; accept/counter from other account.|Message and associated offer state stay synchronized; no unauthorized payment.|POLL
Offline send recovery|Disconnect before send; reconnect and retry once.|Pending/failed state is clear; exactly one delivered message after recovery.|RECOVER|P0
Blocked sender|Block T3; attempt normal contact; unblock and retry.|Block enforced consistently; no blocked messages delivered as successful.|SAVE|P0
Notification badge|Trigger test order/message notification; open badge then mark read/all read.|Correct counts and destination; read state persists after reload.|POLL
Notification ownership|T5 opens notification link owned by T3.|Access denied; notification body stays private.|READ|P0
Push delivery and tap|On signed native build, enable push; background app; trigger test notification and tap.|OS notification arrives and opens correct authorized destination once.|WEBHOOK|P1|Conditional: signed native build and push credentials
''')
group('Bond','BOND','T4','T3','/dating; mobile /bond','Adult synthetic profiles only; approved test image and age/location fixtures.', '''
Create and edit Bond profile|Enter age/location/bio/preferences/photos; save and reopen.|Profile reflects saved values; incomplete/invalid required fields rejected.|SAVE
Like and pass|Like one profile; pass another; reload deck.|Actions persist; deck advances; no self-profile or inappropriate duplicates.|SAVE
Mutual match|T3 likes T4 and T4 likes T3.|Exactly one match; correct private conversation becomes available.|DM|P0
Rewind and premium limits|Use offered rewind/superlike until plan limit is reached.|Allowed action works; limit/upgrade prompt accurate; no unauthorized charge.|SAVE
Report and block in Bond|Report/block controlled profile; revisit deck/chat.|Acknowledgment appears; blocked interaction removed per rules.|SAVE|P0
No matches and preferences|Set preferences producing no candidates; relax them.|Helpful empty state; candidates update; no infinite loading.|SEARCH
''')
group('Jobs and news','PUB','T2','T4,T1','/publisher/apply /jobs /news /admin','Hiring/news publisher fixtures approved by T1; applicant T3; controlled PDF CV.', '''
Publisher application|Apply as hiring company/news outlet with required details; inspect pending status.|One application with correct type; publishing blocked until approval.|SAVE
Publisher decision|T1 approves one test application and rejects another with note.|Applicants see correct decision/note and matching publishing permissions.|POLL|P0
Publish job|Approved hiring account creates QA job with pay/location/type/description.|Job appears once; details and employer attribution correct.|SAVE
Browse/filter jobs|Filter by location/type; search QA title; open result.|Results match filters; correct job detail and application action.|SEARCH
Job application|Applicant submits message and valid attachment; employer opens applications.|One application with correct candidate/file; private attachment restricted.|UPLOAD|P0
Application status|Employer changes supported stage/status; applicant refreshes My applications.|Matching status visible; other employer cannot update it.|POLL
Duplicate and closed applications|Apply twice to same job; then apply to closed job.|Duplicate/closed job rejected clearly; prior application retained.|SAVE
Close/reopen job|Publisher changes job status; inspect public board.|Availability follows status; unauthorized account cannot manage job.|SAVE
Publish news|Approved outlet publishes article with title/body/image/source.|Correct article content and outlet attribution; safe source link opens.|SAVE
News filters and archive|Filter feed; open article; publisher archives/closes test article.|Correct feed results; archived content handled consistently; nonpublisher denied edit.|READ
External jobs/import|Open imported job with external apply link; trigger import only in staging admin flow.|External job labelled/link works; import avoids duplicates and reports failures.|EXTERNAL|P2|Conditional: external job provider configured
''')
group('Plans and payouts','BILL','T2','T1,T3','Settings/SellerUpgrade /payment/success /payment/cancel /payouts','Provider test mode and plan fixtures; no real charges or payouts.', '''
Plan display|Open current upgrade offer and compare plan price/currency/benefits with API.|Only available plans shown; period/currency and benefits agree.|READ
Subscribe success|Select plan; complete provider test payment; return and reload.|Entitlement activates once after verified payment; receipt/success page accurate.|WEBHOOK|P0
Subscription cancellation|Cancel renewal; reload subscription status and billing page.|Cancellation state and remaining access follow disclosed policy.|WEBHOOK
Failed/cancelled plan payment|Cancel or decline checkout; revisit upgrade.|No paid entitlement from failed return; retry remains possible.|PAY|P0
Payout eligibility|Inspect pending/held/completed test sales as seller.|Available/held amounts match order states and fees; unconfirmed order not paid early.|READ|P0
Incomplete payout onboarding|Leave provider requirements incomplete; attempt eligible sale/payout step.|Clear setup requirement; no false bank-connected/paid-out status.|SAVE
Refund/claim hold|Open claim on test paid order; inspect payout status before/after admin resolution.|Payout held during dispute and correctly released/refunded after decision.|WEBHOOK|P0
Expired entitlement|Use expired plan fixture; try seller-only action and renewal.|Expired access handled correctly; renewal restores only intended benefits.|SAVE
''')
group('Staff workspace','TEAM','T1','T2,T3,T4,T5','/team /team/invite; StaffController and StaffInvitationController','T1 admin; T2 manager; T3/T4 employees after invitation; T5 ordinary nonstaff; QA files.', '''
Admin-only menu|Inspect More/admin area as T1, then as ordinary T5 and employee T3.|Main-app Staff workspace link is admin-only; invited workers can use direct /team link.|UI|P0
Unauthorized workspace|T5 opens /team and normal staff download links.|Access explanation; no staff tasks, chat, people or file data exposed.|READ|P0
Concurrent workspace loading|All authorized testers open /team simultaneously; refresh five times.|Tasks/members/messages/files load without pool exhaustion or Workspace unavailable.|PAGE|P0
Email invitation|T1 invites controlled T3 inbox as Employee; T3 opens email and signs in.|Invite arrives; correct verified account can explicitly accept and access workspace.|EMAIL|P0
Link invitation|T1 creates Employee link; T4 registers/verifies then accepts it.|Link survives login/registration; T4 joins as Employee, never platform admin.|SAVE|P0
Email mismatch|T5 opens email-bound T3 invite while signed in as T5.|Mismatch explained; membership not granted and invite not consumed.|SAVE|P0
One-use invitation|Accept link as intended worker; another account tries same link.|Second account cannot join; original acceptance remains valid.|SAVE|P0
Expired/revoked invitation|Use expired fixture; revoke fresh link as admin then open it.|Clear expired/revoked explanation; no staff membership granted.|SAVE|P0
Pending invitation list|Create two links; inspect expiry/role; revoke one; refresh.|Correct pending rows; revoked/accepted invites disappear from pending list.|SAVE
Manager invitation permission|T2 manager attempts invite/member-management screen/API through test client.|Only platform admin can grant/revoke staff access.|READ|P0
Assign task|Admin/manager creates task with assignee, details, priority and due date.|One task in To do with correct employee/details; employee sees it.|POLL|P0
Employee task progress|Assignee moves To do -> In progress -> Blocked -> Done.|Board/count/progress update on other staff clients; state persists after reload.|POLL|P0
Other employee task restriction|T4 attempts to update task assigned to T3.|Update denied; original task state unchanged.|SAVE|P0
Stale concurrent update|Two authorized tabs edit same task version; save different states.|Second stale change is rejected/refreshed; no silent lost update.|SAVE|P0
Task search/filter|Search title/details; enable My tasks; clear filters.|Only matching/assigned tasks shown; counts remain understandable.|SEARCH
Team chat|Send two test messages; reload; load earlier messages in seeded 100+ history.|Correct authors/order; no missing or duplicate history; staff only.|POLL
Shared file upload/list|Upload PDF/DOCX/TXT and supported media; search filename; reload.|Filename, size, uploader and date correct; listing persists; storage configured.|UPLOAD|P0
Shared file permissions|Staff downloads; unrelated T5 tries same normal link; remove staff then retry.|Current staff can download; nonstaff denied; old presigned URL expires within configured minute.|READ|P0
Shared file validation|Try empty, unsupported and >50 MB file; then valid 1 MB file.|Bad files rejected; valid upload succeeds; list remains usable.|SMALLFILE
Remove shared file|Uploader/manager removes test file from list; other employee tries removal.|Authorized removal works; unauthorized removal denied; other files intact.|SAVE
Remove worker|T1 removes T4; T4 retries workspace; inspect tasks formerly assigned to T4.|Access revoked, tasks unassigned; historical messages/files retained as documented.|SAVE|P0
''')
group('Admin and trust','ADMIN','T1','T2,T3','/admin: all nine tabs; claims/trust APIs','Authorized test admin only; seeded reports/claims/users/orders. Use staging for moderation and finance.', '''
Admin access control|Open /admin as T1 then T5; test normal admin detail routes as T5.|Only authorized admin sees records/actions; nonadmin denied.|READ|P0
Dashboard totals|Compare dashboard queues/totals to known seeded reports/orders/users.|Counts and jump links agree with underlying records.|READ
User search/detail|Search QA username/email; inspect user detail and permitted admin edits.|Correct target only; changes persist with no unrelated user modification.|SAVE
Orders investigation|Filter orders; open designated fixture; apply allowed corrective update.|Correct order/audit state; forbidden transition rejected.|SAVE|P0
Sales report|Switch date range; compare sales/refund/fees totals with fixed fixtures.|Correct dates/currency/totals; refunded values not double counted.|READ
Listing moderation|Approve held QA listing; remove another with reason and configured strike.|Visibility/status/strike match decision; seller receives explanation.|POLL|P0
Seller suspension/restore|Suspend controlled seller with reason; test selling; restore.|Restrictions apply and restore correctly; no impact on unrelated seller.|SAVE|P0
Reports queue|Open reported post/user/listing; resolve/dismiss with note.|Correct queue transition and retained decision; no duplicate resolution.|SAVE
Support claim opening|T3 opens eligible order claim with reason; T2 responds with evidence.|Correct participants and order; payout hold activates; third party cannot read case.|POLL|P0
Claim decision|Decide controlled full refund, partial refund and release fixtures.|Amounts and provider/app states agree; decision communicated to participants.|WEBHOOK|P0
Appeal rules|Participant appeals eligible decision with new evidence; try duplicate/expired appeal.|Allowed appeal recorded once; invalid appeal rejected; required independent reviewer enforced.|SAVE|P0
Publisher verification|Review pending company/outlet; approve/reject with reason.|Correct permissions and visible verification state; no generic-user privilege escalation.|POLL
Admin jobs|Inspect imported and publisher jobs; perform supported admin status action.|Target job changes correctly; no unrelated jobs lost.|SAVE
Tax report export|Use fixed synthetic reportable/nonreportable sellers and selected year; download CSV.|Correct year, thresholds, totals and included columns; no other-year/user leakage.|EXPORT|P0
Feedback/support intake|Submit controlled feedback; admin opens intake and follows provided links.|Message appears once with correct context; sensitive information not exposed publicly.|POLL
''')
group('Mobile and resilience','MOB','T5','All','mobile/app routes; responsive web; settings privacy/translation changes','Signed Android/iOS builds where available; desktop Chrome/Firefox and Safari; same isolated test backend.', '''
Native fresh install|Install signed test build; register/login; navigate all visible tabs.|No crash, placeholder dead-end or unexpected permissions; app version recorded.|PAGE|P0
Native session recovery|Sign in; force-close/restart; logout and restart again.|Session persists while valid and fully clears after logout.|PAGE|P0
Native deep links|Open supported listing/order/invite links from message/email with app open and closed.|Correct app/browser destination; login returns safely to authorized content.|PAGE
Native payment return|Complete/cancel provider test checkout from native app.|Returns to correct screen; verified payment state and no duplicate order.|WEBHOOK|P0
Camera/gallery upload|Capture photo; select library image; deny permission once; retry.|Image upload works when allowed; denial has recovery path without crash.|UPLOAD
Background and resume|Background during chat/upload; resume after completion/network switch.|State reconciles without duplicated actions or lost confirmation.|RECOVER
Poor network|Repeat listing load/save/chat on throttled connection with recorded bandwidth/latency.|Loading state remains usable; failures actionable; no falsely completed write.|RECOVER
Offline startup|Launch offline; open cached/public screen; reconnect and retry.|Clear offline state and safe cached display; private content not attributed to wrong account.|RECOVER
Keyboard and safe areas|Fill checkout/chat on small phone with keyboard open; rotate device.|Submit/send and focused field visible; notch/bottom bar do not cover controls.|UI
Browser compatibility|Repeat shared smoke on Chrome, Firefox and Safari/iOS Safari.|Equivalent core behavior; browser-specific failures recorded separately.|PAGE
Accessibility semantics|Use screen reader on login, listing, checkout, invite and chat.|Labels, focus order and alerts announced; icon-only controls have names.|UI
Five-user sustained use|Five testers browse/send/save at normal pace for 15 minutes; record every failure and five timings per key flow.|No rising error rate, cross-account state, unbounded spinner or data loss; latency stays within targets.|PAGE|P0
Upload/download speed scaling|Time 1 MB and 10 MB files; record upload/download bandwidth and five runs.|Correct file bytes; compare observed time to transfer minimum plus processing budget.|UPLOAD
Cold and warm load|Clear browser cache for first navigation; repeat five warm opens.|Record separate cold/warm numbers; no blank screen; proposed warm target met.|PAGE
Unavailable provider recovery|In staging disable mail/storage/payment provider one at a time; trigger dependent action; restore.|Clear failure, no fake success/paid state; retry works after restoration.|RECOVER|P0
Live-stream capability check|Open native livestream on two test devices; verify actual transmitted video/chat rather than preview/mock content.|If only local preview/mock chat exists, mark NOT IMPLEMENTED; do not pass it as real streaming.|PAGE|P1|Source currently includes mock chat: capability gap
Feature parity inventory|Walk every visible native/web menu including wallet/insights/reviews and placeholders.|Each entry maps to working case or explicit capability gap; no silent skipped feature.|PAGE
Safe cleanup|Remove disposable QA listings/posts/files and revoke test links; retain required financial audit records.|No test-only public content or stray staff access remains; cleanup owner recorded.|SAVE
''')
group('Availability, sharing and dashboard','FLOW','T2','T3,T4','/dashboard; listing availability; share dialogs','Service listing, supported post/story/listing; future slots and test notification.', '''
Listing service availability|Seller adds/removes future slots for Hair & Beauty/Skill listing; buyer books one.|Only available slots selectable; timezone correct; booked slot cannot be sold twice.|SAVE|P0
Dashboard sections|Open Listings, Shop, Sales, Orders, Availability, Door, Publishing, Payments and Alerts when eligible.|Each section loads correct data/actions; unavailable role sections are hidden or explained.|READ
Share listing/post/story|Use Share to send each supported content type to test DM; open received card.|Correct rich card and destination; private content still requires authorization.|DM
Copy/share external link|Copy listing/profile/shop link; open it in signed-out browser.|Public links resolve correctly; protected destination requests sign-in safely.|PAGE
Self check-in|Use eligible self-admission ticket flow then try again.|One check-in only, with correct event/holder state; repeat does not double count.|SAVE
Shipping label and cancellation|On configured carrier sandbox create shipment/label; cancel eligible shipment and retry view.|Correct address/service/tracking/label; cancelled shipment reflected without real label charges.|EXTERNAL|P0|Conditional: configured carrier sandbox
''')
# Stable case ordering and identifiers are used by all five execution sheets.
headers=list(cases[0])
for c in cases:
 assert c['Steps'] and c['Expected result'] and c['Target seconds']>0
assert len({c['ID'] for c in cases})==len(cases)
with (OUT/'HustleSpace_Test_Cases.csv').open('w',newline='',encoding='utf-8-sig') as f:
 w=csv.DictWriter(f,fieldnames=headers);w.writeheader();w.writerows(cases)
(OUT/'HustleSpace_Test_Cases.json').write_text(json.dumps(cases,ensure_ascii=False,indent=2),encoding='utf-8')
wb=Workbook();start=wb.active;start.title='Start here'
navy='142B28';lime='CDFF00';muted='EAF2ED'
roles=[
 ('T1','Admin and test coordinator','Authorized platform admin; separate ordinary test account for public flows','Chrome desktop','Admin, staff invitations, moderation, claims, verification, release gate'),
 ('T2','Seller and staff manager','Verified seller; shop owner; event organizer; approved hiring/news publisher; invited manager','Chrome desktop + Android','Listings, shop, services, events, jobs/news; partner for orders/documents'),
 ('T3','Buyer and employee','Verified buyer; invited employee; paid/unpaid test orders','Android Chrome / signed Android build','Checkout, documents, rentals/luggage, swaps, reviews; recipient account'),
 ('T4','Social and employee','Verified social account; invited employee; adult synthetic Bond profile','iPhone Safari / signed iOS build','Feed, communities, stories, DM, Bond, notifications; second concurrent buyer'),
 ('T5','Independent outsider and quality','Ordinary verified nonstaff account; fresh guest sessions; never grant staff in denial tests','Firefox desktop + Safari/Chrome mobile','Registration, settings, accessibility, mobile, performance, unauthorized-role checks'),
]
intro=[
 ('HustleSpace - five-person acceptance test pack','Prepared 21 December 2026; source-based checklist, not a claim that the app passed.'),
 ('Total cases',len(cases)),
 ('How to start','Read this sheet, allocate the five people, fill Run setup, then filter your Tester tab by Assignment.'),
 ('Full list for everyone','Every tester tab includes every case. Lead runs it; partners cooperate; others can rerun only with the required authorized role. Observe-only is not Pass.'),
 ('Shared smoke','All five execute every SM case. Critical P0 multi-user cases need the named partner and evidence from both sides.'),
 ('Accounts','Use separate controlled QA accounts/inboxes and QA-RUN labels. Never share credentials. T1 coordinates admin-only cases; other testers record access denial or authorized staging role rotation.'),
 ('Environment','Use isolated staging plus Stripe/carrier test mode for payment/refund/moderation/destructive cases. Live smoke uses controlled data and read-only checks unless the owner explicitly approves the exact live action.'),
 ('Feature availability','Record the deployed web commit and native version. Local-only or conditional features are Blocked / Not implemented when absent, not Pass. Native livestream source currently contains mock chat.'),
 ('Performance targets','All timings are proposed acceptance budgets. They are NOT measured speed, SLAs, or estimates of time to perform manual steps.'),
 ('Timing protocol','Use 5 runs per timing check on the same device/network. Start/stop as Timer says. Exclude typing/user approvals. Use browser Performance/Network or screen recording; synchronized clocks for cross-device events.'),
 ('Baseline network','Record actual network. Suggested baseline: >=20 Mbps down, >=10 Mbps up, <=100 ms RTT. Test throttled/offline separately; do not compare different networks as the same sample.'),
 ('Uploads','The 20-second upload target assumes 10 MB at >=10 Mbps upload. Transfer floor in seconds = 8 * size in MB / bandwidth in Mbps. Add 10 seconds processing allowance; large-file tests use this adjusted limit.'),
 ('Timing pass rule','With 5 numeric samples: at least 4 <= case target and maximum <= 2 x target. Otherwise Slow. A functional failure remains Fail even when timing passes.'),
 ('Cold starts','Record first uncached launch separately in notes; five warm samples do not prove cold-start performance. A warm target miss is still a defect even if caused by a sleeping backend.'),
 ('Results','Functional status: Not run, Pass, Fail, Blocked, Not applicable, Not implemented, Observed only. For anything except Pass/Not run, give reason/evidence. Timing formulas stay blank until 5 samples exist.'),
 ('Evidence','Record route, role, build, device, exact steps, expected vs actual, screenshot/video and request ID if available. Remove passwords, tokens, private documents and customer details from evidence.'),
 ('Order of execution','1 Accounts/setup. 2 Shared smoke. 3 Seller creates fixtures. 4 Buyers/social partners transact in test mode. 5 Admin/staff workflows. 6 Native/performance/recovery. 7 Retest and cleanup.'),
 ('Release gate','Every P0 case has an assigned owner and passes on target build; all permission/payment/data-loss failures fixed; shared smoke passes for all 5; no hidden Blocked/Not implemented case presented as complete coverage.'),
 ('Five users is not a load test','The concurrent scenarios verify five-user behavior only. They do not establish production capacity, high-load percentiles or full security assurance.'),
 ('Current regressions to prioritize','TEAM-03 concurrent workspace; TEAM-04/05 invitations; DOC-01 private storage; LIST-09 document category; privilege/paid-file isolation.'),
 ('Source baseline','Release/main ed32483 plus current local feature inventory. See Coverage for paths. Verify actual deployed build before marking results.'),
]
for row in intro:start.append(row)
start.append([]);start.append(['Tester','Focus','Account roles','Device suggestion','Responsibilities'])
for row in roles:start.append(row)
setup=wb.create_sheet('Run setup')
setup.append(['Field','Value to fill before testing'])
for field in ['Run ID (QA-date-sequence)','Web base URL','API base URL','Web deployment commit','Android version/build','iOS version/build','Environment (staging/live smoke)','Payment mode verified TEST','Carrier sandbox verified','T1 name / controlled inbox','T2 name / controlled inbox','T3 name / controlled inbox','T4 name / controlled inbox','T5 name / controlled inbox','Browsers and OS versions','Viewport/device sizes','Download Mbps','Upload Mbps','Round-trip latency ms','Timezone','Test start/end','Fixture listing IDs','Fixture shop/event IDs','Fixture order IDs','Invite recipient inboxes','Evidence folder','Cleanup owner']:
 setup.append([field,''])
fixtures=wb.create_sheet('Fixtures')
fixtures.append(['Fixture','Preparation','Used for'])
for row in [
 ('Accounts','Five unique controlled accounts with roles in Start here; additional unverified/expired fixtures in staging only.','AUTH, TEAM, access checks'),
 ('Listings','QA-RUN goods 100 PLN; delivery 10 PLN; all nine categories; two cities; last-unit stock=1; unavailable listing.','DISC, LIST, ORDER'),
 ('Shop/services','Owned shop with 3 products including stock=0; service with two future slots and one contested last slot.','SHOP, FLOW'),
 ('Events','Two events; first capacity=2; valid/used/refunded ticket fixtures; correct timezone.','EVT'),
 ('Luggage/rental','10 kg luggage at 20 PLN/kg; rental with rent/deposit/fees; future viewing slots.','SPEC'),
 ('Files','Known-good PDF (10 pages ~1 MB), DOCX, JPG/PNG, short MP3/MP4, TXT/CSV/ZIP; empty and corrupt file; oversized 11 MB document and 51 MB shared file created locally.','DOC, TEAM, messaging/media'),
 ('Paid/unpaid documents','Same template purchased by two different test buyers; one unpaid order; no real customer data.','DOC'),
 ('Social','Public/private pair; controlled community; >=50 posts and 100+ staff messages for pagination.','SOC, STORY, TEAM'),
 ('Finance','Provider-approved test success/decline/3DS fixtures; delayed webhook; eligible full/partial refund and hold fixtures. No real card numbers in this pack.','ORDER, BILL, ADMIN'),
 ('Admin','Controlled report, held listing, suspended seller, pending publishers, appeal and synthetic tax-report data.','ADMIN'),
 ('Invitation','Fresh email-bound, unrestricted, consumed, revoked and expired fixtures. Expiry simulated in staging, not by waiting 7 days.','TEAM'),
 ('Network','Normal baseline, throttled connection and offline toggles; test backend outage/provider failure injection by operator only.','MOB, recovery'),
 ]:fixtures.append(row)
master=wb.create_sheet('All cases');master.append(headers)
for c in cases:master.append([c[h] for h in headers])
extra=['Assignment','Functional status','Run 1 s','Run 2 s','Run 3 s','Run 4 s','Run 5 s','Median s','Max s','Speed result','Actual result / reason','Evidence / defect ID','Tester / date / build']
for tester,*_ in roles:
 ws=wb.create_sheet(tester+' results');ws.append(headers+extra)
 for i,c in enumerate(cases,2):
  assignment='Shared - run' if c['Lead']=='All' else 'Lead - run' if c['Lead']==tester else 'Partner - coordinate' if tester in c['Partner'].split(',') or c['Partner']=='All' else 'Optional rerun / observe'
  ws.append([c[h] for h in headers]+[assignment,'Not run']+[None]*11)
  # A:M case data, N assignment, O status, P:T five timings, U/V stats, W speed.
  ws.cell(i,21,f'=IF(COUNT(P{i}:T{i})=5,MEDIAN(P{i}:T{i}),"")')
  ws.cell(i,22,f'=IF(COUNT(P{i}:T{i})=5,MAX(P{i}:T{i}),"")')
  ws.cell(i,23,f'=IF(COUNT(P{i}:T{i})<5,"",IF(AND(COUNTIF(P{i}:T{i},"<="&L{i})>=4,MAX(P{i}:T{i})<=2*L{i}),"Within target","Slow"))')
 status=DataValidation(type='list',formula1='"Not run,Pass,Fail,Blocked,Not applicable,Not implemented,Observed only"');status.errorTitle='Choose a listed status';status.error='Use the dropdown status.';status.showErrorMessage=True;ws.add_data_validation(status);status.add(f'O2:O{len(cases)+1}')
 timing=DataValidation(type='decimal',operator='greaterThanOrEqual',formula1='0',allow_blank=True);timing.showErrorMessage=True;ws.add_data_validation(timing);timing.add(f'P2:T{len(cases)+1}')
 for col in ['P','Q','R','S','T','U','V']:
  for cell in ws[col][1:]:cell.number_format='0.00'
 ws.conditional_formatting.add(f'O2:O{len(cases)+1}',CellIsRule(operator='equal',formula=['"Fail"'],fill=PatternFill('solid',fgColor='FFDADA')))
 ws.conditional_formatting.add(f'W2:W{len(cases)+1}',CellIsRule(operator='equal',formula=['"Slow"'],fill=PatternFill('solid',fgColor='FFE7BA')))
summary=wb.create_sheet('Summary');summary.append(['Tester','Cases listed','Lead/shared assignments','Pass','Fail','Blocked','Not implemented','Not run','Slow timings'])
for n,(tester,*_) in enumerate(roles,2):
 sheet=f"'{tester} results'";last=len(cases)+1
 summary.append([tester,len(cases),sum(c['Lead'] in ['All',tester] for c in cases),f'=COUNTIF({sheet}!O2:O{last},"Pass")',f'=COUNTIF({sheet}!O2:O{last},"Fail")',f'=COUNTIF({sheet}!O2:O{last},"Blocked")',f'=COUNTIF({sheet}!O2:O{last},"Not implemented")',f'=COUNTIF({sheet}!O2:O{last},"Not run")',f'=COUNTIF({sheet}!W2:W{last},"Slow")'])
coverage=wb.create_sheet('Coverage');coverage.append(['Feature area','Cases','Lead','Source / route','Status'])
for area in dict.fromkeys(c['Area'] for c in cases):
 subset=[c for c in cases if c['Area']==area];coverage.append([area,len(subset),subset[0]['Lead'],subset[0]['Route / source'],'Checklist authored; execution not claimed'])
coverage.append(['Local-only / conditional','See Availability column','T5','Translations, privacy choices, digital shop, signed mobile integrations','Do not count unavailable features as passed'])
coverage.append(['Capability gap','MOB-16','T5','mobile/app/livestream.js','Mock chat/local preview is not a production streaming feature'])
bugs=wb.create_sheet('Defects');bugs.append(['Defect ID','Case ID','Severity','Build / environment','Tester / role','Steps to reproduce','Expected','Actual','Time samples / target','Evidence','Owner','Status','Retest result'])
for _ in range(25):bugs.append(['']*13)
# Consistent readable, filterable workbook. Long procedure cells wrap rather than truncate.
for ws in wb:
 ws.freeze_panes='D2' if ws.title=='All cases' or ws.title.endswith('results') else 'A2'
 ws.sheet_view.zoomScale=85
 ws.auto_filter.ref=ws.dimensions
 for cell in ws[1]:cell.fill=PatternFill('solid',fgColor=navy);cell.font=Font(color='FFFFFF',bold=True);cell.alignment=Alignment(wrap_text=True,vertical='center')
 ws.row_dimensions[1].height=32
 for row in ws.iter_rows(min_row=2):
  for cell in row:
   cell.alignment=Alignment(vertical='top',wrap_text=True)
   cell.font=Font(name='Calibri',size=11)
   if cell.row%2==0:cell.fill=PatternFill('solid',fgColor='F1F6F3')
  ws.row_dimensions[row[0].row].height=82 if ws.title=='All cases' or ws.title.endswith('results') else 48
 for col in range(1,ws.max_column+1):ws.column_dimensions[get_column_letter(col)].width=22
 ws.sheet_properties.pageSetUpPr.fitToPage=True
 ws.page_setup.orientation='landscape';ws.page_setup.paperSize=ws.PAPERSIZE_A3;ws.page_setup.fitToWidth=1;ws.page_setup.fitToHeight=0
 ws.print_title_rows='1:1'
 if ws.title=='All cases' or ws.title.endswith('results'):
  widths={'A':12,'B':24,'C':34,'D':10,'E':14,'F':10,'G':36,'H':50,'I':65,'J':65,'K':52,'L':14,'M':42,'N':26,'O':20,'P':12,'Q':12,'R':12,'S':12,'T':12,'U':12,'V':12,'W':18,'X':60,'Y':35,'Z':35}
  for col,width in widths.items():ws.column_dimensions[col].width=width
  for col in ['G','H','K','M']:ws.column_dimensions[col].hidden=True
  ws.print_area=f'A1:Z{len(cases)+1}' if ws.title.endswith('results') else f'A1:M{len(cases)+1}'
start.column_dimensions['A'].width=30;start.column_dimensions['B'].width=105
start.column_dimensions['C'].width=65;start.column_dimensions['D'].width=30;start.column_dimensions['E'].width=65
for i in range(2,len(intro)+1):start.row_dimensions[i].height=58
setup.column_dimensions['A'].width=38;setup.column_dimensions['B'].width=90
fixtures.column_dimensions['A'].width=28;fixtures.column_dimensions['B'].width=110;fixtures.column_dimensions['C'].width=35
coverage.column_dimensions['D'].width=65;coverage.column_dimensions['E'].width=70
for col in ['F','G','H','J']:bugs.column_dimensions[col].width=60
path=OUT/'HustleSpace_5_Tester_Test_Pack.xlsx';wb.save(path)
# Verify persisted structures, formulas, status defaults and UTF-8 output.
check=load_workbook(path)
assert check['All cases'].max_row==len(cases)+1
for tester,*_ in roles:
 ws=check[tester+' results'];assert ws.max_row==len(cases)+1
 assert all(ws.cell(i,15).value=='Not run' for i in range(2,len(cases)+2))
 assert all(ws.cell(i,23).data_type=='f' for i in range(2,len(cases)+2))
assert len(check.sheetnames)==12
counts=Counter(c['Area'] for c in cases)
readme=f'''# HustleSpace: five-person acceptance tests

Prepared **21 December 2026**. **{len(cases)} cases across {len(counts)} feature areas**, with a complete result sheet for each of five testers. These are instructions and proposed response-time targets; the cases have **not** been executed as a full suite.

Open [the Excel workbook](HustleSpace_5_Tester_Test_Pack.xlsx), start with **Start here**, fill **Run setup**, and use the five **T1–T5 results** tabs. The [CSV](HustleSpace_Test_Cases.csv) can be imported into another tracker. The [JSON](HustleSpace_Test_Cases.json) and generator preserve the cases for future updates.

## Five testers

| Tester | Lead responsibility | Partner role |
|---|---|---|
| T1 | Admin, trust/safety, staff workspace and invitations | Coordinates authorized admin actions and controlled fixtures |
| T2 | Seller, shops, appointments, events, jobs/news, payouts | Seller/manager/organizer for buyer scenarios |
| T3 | Buyer, checkout, documents, rentals/luggage, swaps | Invited employee; second side of transaction scenarios |
| T4 | Feed, communities, stories, messages, Bond, notifications | Invited employee; concurrent buyer/social partner |
| T5 | Accounts, settings, cross-device, accessibility and performance | Ordinary nonstaff account for denial tests |

Every tester receives every case. Filter **Assignment** for **Lead - run**, **Partner - coordinate**, and **Shared - run** first. All five run the shared smoke checks. Other rows are available for an authorized second pass; observing an admin action is not the same as independently passing it. If five independent executions of an admin-only case are required, provision five separate authorized accounts in staging and rotate roles; never share an admin password.

## How to measure processing speed

1. Record build, device, browser, network speed, latency and timezone before the run.
2. Follow the exact **Timer** start/end definition. Exclude human typing, payment entry and manual approval time.
3. Record five samples in seconds in each tester sheet. Use DevTools timing for requests and a screen recording/stopwatch for visible/cross-device completion.
4. **Speed result** calculates only after five numeric samples: at least four must be at or below target, and the maximum no more than twice target. Median and maximum are also calculated by Excel/Sheets. Formula caches are blank until a spreadsheet application recalculates.
5. Record cold launch, slow network and background-resume separately. Do not mix them into warm baseline samples.
6. Mark functional results independently: fast wrong output is still a failure. Never write measured values until someone performs the test.

Typical proposed targets: feedback 0.2 s, reads 2 s, usable pages/saves 3 s, staff poll visibility 12 s, direct-message visibility 10 s, document open/export 10 s, test-payment background confirmation 30 s, and email delivery 120 s. Each case carries its own applicable target. These are proposed acceptance budgets, not measured speed or contractual service levels.

For uploads, use the actual fixture size and network rate: transfer minimum = 8 × MB / Mbps seconds; allow a further 10 seconds processing. The default 20-second target assumes 10 MB and at least 10 Mbps upload. A 51 MB boundary fixture tests rejection, not a successful 20-second transfer.

## Run order and evidence

1. T1 sets up the isolated environment and controlled roles; all five complete shared smoke.
2. T2 creates the QA listings, shop, services and events; T1 approves publisher fixtures.
3. T3/T4 perform purchases, offers, messages and collaborative documents with T2.
4. T1 runs staff/admin scenarios with the named partners; T5 tests ordinary-account denial.
5. T5 coordinates native, browser, offline and five-user concurrency passes. Five people do not constitute a production capacity test.
6. Log failures in **Defects**, fix/retest against an identified build, then remove disposable QA content and revoke test invitations. Preserve financial audit records.

Use a staging/test payment and carrier environment for money movement, refunds, moderation and outage simulations. Live smoke must use controlled accounts/data. Email tests send only to the testers' controlled inboxes. No credentials, real customer files or personal card details belong in the workbook.

## Release decision

All P0 cases must pass on the target build with the required role coverage; all five shared smoke runs must pass. Any wrong money movement, unauthorized data access, lost data or unresolved storage/workspace regression blocks release. Blocked, Not implemented and Observed only do not count as Pass. A feature absent from the deployed build remains a named coverage gap rather than a silently skipped feature.

## Coverage and limits

The inventory comes from `frontend/src/App.jsx`, frontend page/component and API code, backend feature controllers, `mobile/app`, and `docs/LAUNCH_READINESS.md`. Release/main `ed32483` supplies staff/document functionality; local working-tree translations, privacy changes and digital-shop code are separately labelled in **Availability**. The native livestream screen contains mock chat, so it has a capability check, not an assumed production streaming pass. Provider-dependent features require configured test integrations.

| Feature area | Cases |
|---|---:|
'''+''.join(f'| {area} | {number} |\n' for area,number in counts.items())+'''
This is a route/feature acceptance baseline, not a proof of every possible input, complete penetration testing or full load capacity. During the menu walk-through, add any newly exposed behavior to the same case format rather than marking it covered by assumption.
'''
(OUT/'README.md').write_text(readme,encoding='utf-8')
print(json.dumps({'cases':len(cases),'areas':len(counts),'sheets':check.sheetnames,'lead_counts':dict(Counter(c['Lead'] for c in cases)),'workbook_bytes':path.stat().st_size},indent=2))
