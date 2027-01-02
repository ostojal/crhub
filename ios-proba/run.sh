#!/bin/bash
# Privremena proba u simulatoru, sa izmišljenim podacima u lokalnoj bazi
export NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321 SUPABASE_SERVICE_ROLE_KEY=x AUTH_SECRET=test-secret-test-secret-test-secret AUTH_GOOGLE_ID=gid AUTH_GOOGLE_SECRET=gs APP_URL=http://localhost:3000 AUTH_TRUST_HOST=1 AUTH_URL=http://localhost:3000 NEXT_TELEMETRY_DISABLED=1
T=$1
node -e 'import("next-auth/jwt").then(async j=>require("fs").writeFileSync("/tmp/session.txt",await j.encode({token:{sub:"g1",email:"test@example.com",name:"Test Korisnik"},secret:process.env.AUTH_SECRET,salt:"authjs.session-token"})))'
PGBIN=$(ls -d /opt/homebrew/opt/postgresql@*/bin | tail -1) POSTGREST=$PWD/pgr/postgrest PGWORK=/tmp/crhub-pg bash ios-proba/up.sh $PWD > db.log 2>&1 || cat db.log
npx next start -p 3001 > web.log 2>&1 &
node -e 'const h=require("http");h.createServer((q,s)=>{const t=Date.now();const r=h.request({host:"127.0.0.1",port:3001,path:q.url,method:q.method,headers:q.headers},r=>{s.writeHead(r.statusCode,r.headers);r.pipe(s);r.on("end",()=>console.log(new Date().toISOString().slice(11,23),q.method,q.url,r.statusCode,Date.now()-t+"ms"))});r.on("error",e=>{console.log("ERR",q.url,e.code);s.destroy()});q.pipe(r)}).listen(3000)' > proxy.log 2>&1 &
UDID=$(xcrun simctl list devices available -j | python3 -c 'import json,sys;d=json.load(sys.stdin)["devices"];print([x["udid"] for r in sorted(d) if "iOS-26" in r for x in d[r] if x["name"] in ("iPhone 17","iPhone 17 Pro")][-1])')
xcrun simctl bootstatus $UDID -b > /dev/null
xcrun simctl install $UDID build/Build/Products/Debug-iphonesimulator/CRHub.app
(while [ ! -f /tmp/push1 ]; do sleep 1; done; sleep 1; echo '{"aps":{"alert":{"title":"Odgovor: Ana Nikolić","body":"Hvala na pozivu, rado bismo čuli više detalja o saradnji."},"sound":"default","badge":3,"category":"INBOX","thread-id":"ana"},"url":"/inbox?m=3","inboxId":3}' > /tmp/p.json; xcrun simctl push $UDID com.ostojal.crhub /tmp/p.json > push.log 2>&1; mkdir -p out; for i in 1 2; do xcrun simctl io $UDID screenshot --type=jpeg out/A9$i-baner.jpg >/dev/null 2>&1; sips -Z 1100 out/A9$i-baner.jpg > /dev/null; done) &
xcrun simctl launch $UDID com.apple.Preferences > /dev/null 2>&1; for i in $(seq 30); do curl -sf localhost:3000/login > /dev/null && break; sleep 1; done; sleep 20
for try in 1 2 3; do rm -rf smoke.xcresult /tmp/push1; xcodebuild test -project ios-proba/Smoke.xcodeproj -scheme Smoke -only-testing:Smoke/$T -destination "id=$UDID" -derivedDataPath build2 -resultBundlePath smoke.xcresult > test.log 2>&1; grep -q 'Failed to launch' test.log || break; echo ponovo; done
grep -E "SMOKE|error:|passed|failed" test.log | head -80
xcrun xcresulttool export attachments --path smoke.xcresult --output-path shots > /dev/null
python3 - <<'P'
import json,os,subprocess,base64
os.makedirs("out",exist_ok=True)
for t in json.load(open("shots/manifest.json")):
    for a in t["attachments"]:
        n=a["suggestedHumanReadableName"].rsplit("_",2)[0]
        if not n[:1] in "ABC" or not n[1:3].isdigit(): continue
        f=f"out/{n}.jpg"
        subprocess.run(["sips","-s","format","jpeg","-s","formatOptions","60","-Z","1100","shots/"+a["exportedFileName"],"--out",f],stdout=subprocess.DEVNULL)
        b=base64.b64encode(open(f,"rb").read()).decode()
        for i in range(0,len(b),4000): print("IMG",n,i//4000,b[i:i+4000])
import glob
for f in sorted(glob.glob("out/A9*.jpg")):
    b=base64.b64encode(open(f,"rb").read()).decode()
    for i in range(0,len(b),4000): print("IMG",f[4:-4],i//4000,b[i:i+4000])
P
grep -iE "error|⨯" web.log | sort | uniq -c | head -20
for f in ~/Library/Logs/DiagnosticReports/CRHub*; do [ -f "$f" ] && head -c 5000 "$f"; done
xcrun simctl spawn $UDID log show --last 12m --predicate 'process == "CRHub" AND (messageType == fault OR messageType == error) AND (subsystem BEGINSWITH "com.apple.runtime" OR subsystem BEGINSWITH "com.apple.SwiftUI" OR eventMessage CONTAINS "ecod")' --style compact 2>/dev/null | cut -c1-260 | sort -k5 | uniq -f4 | tail -25

cat push.log
echo "== server"; cat proxy.log | tail -150
echo "== aplikacija"; xcrun simctl spawn $UDID log show --last 12m --predicate 'eventMessage BEGINSWITH "PROBA"' --style compact 2>/dev/null | cut -c12-23,80-240 | tail -150

echo "== gasenje"; sleep 15; ls -la ~/Library/Logs/DiagnosticReports | tail -8
for f in ~/Library/Logs/DiagnosticReports/*CRHub*; do [ -f "$f" ] && head -c 9000 "$f"; done
xcrun simctl spawn $UDID log show --last 10m --style compact --predicate '(process == "runningboardd" OR process == "SpringBoard" OR process == "CRHub") AND eventMessage CONTAINS[c] "crhub" AND NOT eventMessage CONTAINS "WebKit" AND (eventMessage CONTAINS[c] "terminat" OR eventMessage CONTAINS[c] "exited" OR eventMessage CONTAINS[c] "crash" OR eventMessage CONTAINS[c] "authoriz" OR eventMessage CONTAINS[c] "notification request")' 2>/dev/null | cut -c1-330 | tail -50
