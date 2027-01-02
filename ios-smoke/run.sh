#!/bin/bash
# Privremena proba u simulatoru, sa lažnom bazom
set -x
export NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321 SUPABASE_SERVICE_ROLE_KEY=x AUTH_SECRET=test-secret-test-secret-test-secret AUTH_GOOGLE_ID=gid AUTH_GOOGLE_SECRET=gs APP_URL=http://localhost:3000 AUTH_TRUST_HOST=1 AUTH_URL=http://localhost:3000 NEXT_TELEMETRY_DISABLED=1
openssl ecparam -name prime256v1 -genkey -noout | openssl pkcs8 -topk8 -nocrypt -out ios-smoke/key.p8
export APNS_TEAM_ID=T APNS_KEY_ID=K APNS_BUNDLE_ID=com.ostojal.crhub APNS_PRIVATE_KEY="$(cat ios-smoke/key.p8)"
node -e 'import("next-auth/jwt").then(async j=>require("fs").writeFileSync("/tmp/session.txt",await j.encode({token:{sub:"g1",email:"test@example.com",name:"Test Korisnik"},secret:process.env.AUTH_SECRET,salt:"authjs.session-token"})))'
node ios-smoke/db.mjs > db.log 2>&1 &
node ios-smoke/apns-server.cjs > apns.log 2>&1 &
NODE_OPTIONS="--require $PWD/ios-smoke/apns-mock.cjs" npx next start > web.log 2>&1 &
UDID=$(xcrun simctl list devices available -j | python3 -c 'import json,sys;d=json.load(sys.stdin)["devices"];print([x["udid"] for r in sorted(d) if "iOS-26" in r for x in d[r] if x["name"] in ("iPhone 17","iPhone 17 Pro")][-1])')
xcrun simctl boot $UDID; xcrun simctl bootstatus $UDID -b
xcrun simctl spawn $UDID defaults write -g AppleLanguages -array en
xcrun simctl install $UDID build/Build/Products/Debug-iphonesimulator/CRHub.app
push() { cat > /tmp/p.json <<P
{"aps":{"alert":{"title":"Odgovor: Ana Nikolić","body":"Hvala na pozivu, rado bismo čuli više detalja o saradnji."},"sound":"default","badge":3,"category":"INBOX","thread-id":"ana"},"url":"/api/inbox/3/open","inboxId":3}
P
xcrun simctl push $UDID com.ostojal.crhub /tmp/p.json; }
rm -f /tmp/push*; (for k in 1 2 3; do while [ ! -f /tmp/push$k ]; do sleep 1; done; sleep 2; push; done) &
(cd ios-smoke && xcodegen generate)
xcodebuild test -project ios-smoke/Smoke.xcodeproj -scheme Smoke -destination "id=$UDID" -derivedDataPath build2 -resultBundlePath smoke.xcresult > test.log 2>&1
grep -E "SMOKE|error:|passed|failed" test.log | head -80
xcrun xcresulttool export attachments --path smoke.xcresult --output-path shots > /dev/null
python3 - <<'P'
import json,os,subprocess
os.makedirs("out",exist_ok=True)
for t in json.load(open("shots/manifest.json")):
    for a in t["attachments"]:
        n=a["suggestedHumanReadableName"].rsplit("_",2)[0]; n=("L" if "Login" in t["testIdentifier"] else "")+n
        subprocess.run(["sips","-s","format","jpeg","-Z","1100","shots/"+a["exportedFileName"],"--out",f"out/{n}.jpg"],stdout=subprocess.DEVNULL)
P
cp db.log apns.log web.log out/; xcrun simctl spawn $UDID log show --last 10m --predicate 'process == "CRHub" AND messageType == fault' --style compact 2>/dev/null | tail -40 > out/faults.log
ls ~/Library/Logs/DiagnosticReports 2>/dev/null | grep -i crhub; cp ~/Library/Logs/DiagnosticReports/CRHub* out/ 2>/dev/null; ls out
