# Baut den Siri-Kurzbefehl und lässt ihn von Apple signieren (nur auf dem Mac). Enthält keinen Schlüssel, den fragt iOS beim Hinzufügen ab.
# Aufruf: python3 siri/bauen.py [Adresse] [Zieldatei]
import plistlib, subprocess, sys, tempfile, os
URL = sys.argv[1] if len(sys.argv) > 1 else "https://allorina.example.workers.dev"
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), "../public/Allorina.shortcut")
KEY, ASK, GET = "A1B2C3D4-0001-4000-8000-000000000001", "A1B2C3D4-0002-4000-8000-000000000002", "A1B2C3D4-0003-4000-8000-000000000003"
var = lambda uuid, name: {"OutputUUID": uuid, "OutputName": name, "Type": "ActionOutput"}
def text(before, v): return {"Value": {"string": before + "\ufffc", "attachmentsByRange": {"{%d, 1}" % len(before): v}}, "WFSerializationType": "WFTextTokenString"}
plain = lambda s: {"Value": {"string": s}, "WFSerializationType": "WFTextTokenString"}
fields = lambda *kv: {"Value": {"WFDictionaryFieldValueItems": [{"WFItemType": 0, "WFKey": plain(k), "WFValue": v} for k, v in kv]}, "WFSerializationType": "WFDictionaryFieldValue"}
act = lambda name, **p: {"WFWorkflowActionIdentifier": "is.workflow.actions." + name, "WFWorkflowActionParameters": p}
flow = {
  "WFWorkflowName": "Auf die Liste", "WFWorkflowClientVersion": "2605.0.5", "WFWorkflowMinimumClientVersion": 900, "WFWorkflowMinimumClientVersionString": "900",
  "WFWorkflowIcon": {"WFWorkflowIconStartColor": 4282601983, "WFWorkflowIconGlyphNumber": 59511},
  "WFWorkflowTypes": [], "WFWorkflowInputContentItemClasses": [], "WFWorkflowOutputContentItemClasses": [], "WFWorkflowHasShortcutInputVariables": False,
  "WFWorkflowImportQuestions": [{"ActionIndex": 0, "Category": "Parameter", "ParameterKey": "WFTextActionText", "DefaultValue": "", "Text": "Füge hier deinen Siri-Schlüssel aus Allorina ein."}],
  "WFWorkflowActions": [
    act("gettext", UUID=KEY, WFTextActionText=""),
    act("ask", UUID=ASK, WFAskActionPrompt="Was soll auf die Liste?", WFInputType="Text"),
    act("downloadurl", UUID=GET, WFURL=URL + "/api/siri", WFHTTPMethod="POST", ShowHeaders=True, WFHTTPBodyType="JSON",
        WFHTTPHeaders=fields(("Authorization", text("Bearer ", var(KEY, "Text")))), WFJSONValues=fields(("text", text("", var(ASK, "Eingabe"))))),
    act("showresult", Text=text("", var(GET, "Inhalt der URL"))),
    act("nothing"), # sonst fragt iOS, ob der Kurzbefehl die Antwort ausgeben darf
  ]}
with tempfile.TemporaryDirectory() as d:
    raw = os.path.join(d, "Auf die Liste.shortcut")
    with open(raw, "wb") as f: plistlib.dump(flow, f, fmt=plistlib.FMT_BINARY)
    r = subprocess.run(["shortcuts", "sign", "--mode", "anyone", "--input", raw, "--output", OUT], capture_output=True, text=True)
    if r.returncode or not os.path.exists(OUT): sys.exit("Signieren fehlgeschlagen: " + r.stderr[-300:])
print(OUT, os.path.getsize(OUT), "Bytes")
