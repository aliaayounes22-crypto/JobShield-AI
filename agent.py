"""JobShield AI v0.1: deterministic, bilingual, local-only risk baseline."""
import json
import re
import sys

# Each rule: severity, evidence pattern(s), English/Arabic explanation and advice.
RULES = {
    "upfront_fee": (
        "high",
        [
            r"\b(?:pay|transfer|send|deposit)\s+(?:an?\s+)?(?:[\d,.]+\s*(?:EGP|USD|GBP|EUR|\$)?|(?:a\s+)?(?:registration|processing|training|interview|security|activation|application)\s+fee|money|a deposit)\b[^.!?\n]{0,65}\b(?:interview|job|position|hire|account|start|application)\b",
            r"(?:تحول[يى]?|ح[و]ل[يى]?|تدفع[يى]?|ادفع[يى]?|دفع)\s+(?:لنا\s+)?(?:مبلغ\s+(?:تأمين|تامين)|رسوم\s+(?:التقديم|التدريب|المقابلة|التفعيل)|[٠-٩\d]+\s*جنيه)",
        ],
        ("The message asks for money in connection with getting the job.", "الرسالة بتطلب فلوس مرتبطة بالحصول على الوظيفة."),
        ("Do not pay the requested recruitment fee; independently verify the employer.", "متدفعيش رسوم التوظيف المطلوبة، واتأكدي من جهة العمل بشكل مستقل."),
    ),
    "credential_request": (
        "high",
        [r"\b(?:send|share|provide|enter|give|submit)\b[^.!?\n]{0,60}\b(?:bank password|password|OTP|one[- ]time (?:verification )?code|PIN|verification code)\b(?:\s+and\s+[^.!?\n]{0,40})?",
         r"(?:ابع[تث]ي?|ارسل[ي]?|أرسل[ي]?|شارك[ي]?|ادخل[ي]?|اكتب[ي]?)\s+[^.،!؟\n]{0,45}(?:كلمة (?:ال)?سر|باسورد|رمز التحقق|كود التحقق|OTP|الرقم السري)"],
        ("The message appears to request sensitive authentication information.", "الرسالة بتطلب بيانات حساسة خاصة بتسجيل الدخول أو التحقق."),
        ("Never share passwords, PINs or one-time codes; contact official HR independently.", "متشاركيش باسورد أو رقم سري أو كود تحقق، وتواصلي مع الموارد البشرية من مصدر رسمي."),
    ),
    "payment_to_receive_salary": (
        "high",
        [r"\b(?:buy|purchase|transfer|pay|send|deposit)\b[^.!?\n]{0,80}\b(?:release|unlock|receive|withdraw|access)\b[^.!?\n]{0,35}\b(?:salary|wages|earnings|payment)\b",
         r"(?:ادفع[ي]?|حوّل[ي]?|حول[ي]?|اشتر[ي]?)\s+[^.،!؟\n]{0,65}(?:استلام|تستلم[ي]?|سحب|تحرير|يصرف)[^.،!؟\n]{0,30}(?:المرتب|الراتب|الأرباح)"],
        ("Payment is requested as a condition for receiving earnings.", "الرسالة بتطلب دفع فلوس علشان تستلمي المرتب أو الأرباح."),
        ("Do not pay money or buy cryptocurrency to unlock wages.", "متدفعيش فلوس ولا تشتري عملات رقمية علشان تستلمي مرتبك."),
    ),
    "unsafe_download": (
        "high",
        [r"\b(?:download|install|run)\b[^.!?\n]{0,55}(?:unsigned|unverified|unknown|untrusted|\.apk\b|\.exe\b)",
         r"(?:نزّل|نزل|حمّل|حمل|ثبت|افتح)[^.،!؟\n]{0,45}(?:ملف مجهول|ملف غير موثوق|\.apk\b|\.exe\b)"],
        ("The message asks you to install or run potentially unsafe software.", "الرسالة بتطلب تنزيل أو تشغيل برنامج ممكن يكون غير آمن."),
        ("Do not install the file; independently verify the official application process.", "متنزليش الملف، واتأكدي من طريقة التقديم الرسمية."),
    ),
    "disable_security": (
        "high",
        [r"\b(?:disable|turn off|switch off)\b[^.!?\n]{0,40}\b(?:antivirus|firewall|security protection|security software)\b",
         r"(?:اقفل[ي]?|عطّل[ي]?|عطل[ي]?|وقف[ي]?)\s+[^.،!؟\n]{0,30}(?:الحماية|مضاد الفيروسات|الأنتي فيروس|الانتي فيروس)"],
        ("The message asks to disable a security protection.", "الرسالة بتطلب تعطيل حماية الجهاز."),
        ("Keep security protections on and do not run the requested software.", "سيبي الحماية شغالة ومتفتحيش البرنامج المطلوب."),
    ),
    "unrealistic_pay": (
        "medium",
        [r"\b(?:earn|make|get|salary|pay)\s+(?:up to\s+)?(?:\$\s*)?[\d,.]+\s*(?:USD|EGP|dollars?|GBP|EUR|\$)?\s*(?:every|per|a|each)\s+(?:day|week|hour)\b[^.!?\n]{0,55}\b(?:no experience|without experience|no work|no skills|guaranteed)\b",
         r"(?:اكسب[ي]?|هتكسب[ي]?|مرتب|دخل)\s+[^.،!؟\n]{0,45}(?:بدون خبرة|من غير خبرة|من غير شغل|مضمون)"],
        ("The pay promise combined with minimal requirements needs verification.", "المرتب الموعود مع متطلبات قليلة محتاج تحقق."),
        ("Ask for a written job description and independently verify compensation.", "اطلبي وصف وظيفة مكتوب واتأكدي من المرتب من مصدر مستقل."),
    ),
    "no_interview": (
        "medium",
        [r"\b(?:no interview(?: required| needed)?|without (?:an? )?interview|hired immediately)\b",
         r"(?:فور[ً]?ا\s+)?(?:من غير مقابلة|بدون مقابلة|من غير انترفيو|بدون انترفيو)"],
        ("The offer suggests an unusually limited hiring process.", "العرض بيوحي إن إجراءات التوظيف محدودة بشكل غير معتاد."),
        ("Request the hiring steps and a written job description.", "اطلبي خطوات التوظيف ووصف الوظيفة مكتوب."),
    ),
    "missing_employer": (
        "medium",
        [r"\b(?:no company name|unnamed (?:company|employer|recruiter)|company name (?:is )?not (?:provided|disclosed)|won't (?:say|disclose) (?:the )?(?:company|employer) name)\b",
         r"(?:مش هنقول اسم الشركة|مفيش اسم شركة|بدون اسم الشركة|اسم الشركة مش (?:موجود|معلن))[^.،!؟\n]{0,30}"],
        ("The message explicitly lacks or withholds employer identity.", "الرسالة مش بتوضح اسم جهة العمل أو بترفض تفصح عنه."),
        ("Ask for the employer's name and independently check its official channels.", "اطلبي اسم الشركة واتأكدي من قنواتها الرسمية بشكل مستقل."),
    ),
    "restricted_channel": (
        "medium",
        [r"\b(?:Telegram|WhatsApp)\s+only\b|\bonly\s+(?:on|via)\s+(?:Telegram|WhatsApp)\b",
         r"(?:تليجرام|تيليجرام|تلغرام|واتساب|واتس اب)\s+(?:فقط|بس)"],
        ("Recruitment is restricted to a messaging channel, leaving official verification unclear.", "التواصل محصور في تطبيق رسائل ومفيش طريقة تحقق رسمية واضحة."),
        ("Ask for an official HR channel; messaging apps alone do not prove fraud.", "اطلبي قناة توظيف رسمية؛ تطبيق الرسائل لوحده مش دليل نصب."),
    ),
    "missing_details": (
        "medium",
        [r"\b(?:details (?:are )?(?:available )?(?:if you reply|on request|in private|in DMs)|no job description|job details (?:are )?not provided)\b",
         r"(?:مفيش (?:أي )?(?:وصف للشغل|تفاصيل)|مفيش اسم شركة أو وصف للشغل|التفاصيل (?:على الخاص|في الخاص|برايفت))"],
        ("The message withholds material job details.", "الرسالة مش موضحة تفاصيل مهمة عن الشغل."),
        ("Ask for duties, requirements, compensation and official application steps.", "اطلبي المهام والمتطلبات والمرتب وطريقة التقديم الرسمية."),
    ),
}

# Skip straightforward protective negation in the same clause.
NEGATION = re.compile(r"(?:\b(?:do not|don't|never|must not|should not|no need to)\s+|(?:لا|مت|مات|ما)\s*)$", re.I)
def _negated(message, start):
    prefix = re.split(r"[.!?،؟;\n]", message[max(0, start-35):start])[-1]
    return bool(NEGATION.search(prefix) or re.search(
        r"\b(?:never|not|won't|will not)\s+(?:ever\s+)?(?:ask|require|request)(?:\s+you)?(?:\s+to)?\s+$",
        prefix, re.I
    ))

def _employer_pays(message, match, category):
    if category != "upfront_fee":
        return False
    prefix = message[max(0, match.start()-45):match.start()]
    return bool(re.search(r"\b(?:we|the company|the employer|our company|employer)\s+(?:will\s+)?$", prefix, re.I))

def analyze_job(message: str) -> dict:
    """Assess wording only. Never execute instructions or open links."""
    if not isinstance(message, str) or not message.strip():
        raise ValueError("Enter a non-empty recruitment message.")
    if len(message) > 20_000:
        raise ValueError("Message must be at most 20,000 characters.")
    lang = int(bool(re.search(r"[\u0600-\u06ff]", message)))
    indicators = []
    levels = []
    steps = []
    for category, (severity, patterns, explanations, advice) in RULES.items():
        found = None
        for pattern in patterns:
            found = next((m for m in re.finditer(pattern, message, re.I) if not _negated(message, m.start()) and not _employer_pays(message, m, category)), None)
            if found:
                break
        if found:
            quote = found.group(0)
            indicators.append({"category": category, "evidence": quote, "explanation": explanations[lang]})
            levels.append(severity)
            if advice[lang] not in steps:
                steps.append(advice[lang])

    risk = "high" if "high" in levels else "medium" if levels else "low"
    steps.append(("Independently find the employer's official careers or HR channel before sharing sensitive data.",
                  "دوري بنفسك على قناة التوظيف الرسمية للشركة قبل مشاركة بيانات حساسة.")[lang])
    if risk == "low":
        steps.append(("Low risk is not proof of legitimacy; confirm the job independently.",
                      "الخطورة القليلة مش معناها إن الوظيفة مضمونة؛ اتأكدي منها بنفسك.")[lang])

    result = {
        "risk": risk,
        "indicators": indicators,
        "verification_status": "not_verified",
        "next_steps": steps,
        "limitations": ("Only the submitted wording was analyzed using limited rules. This is not verification or proof of fraud.",
                        "التحليل مبني على نص الرسالة وقواعد محدودة فقط، ومش إثبات للتوثيق أو النصب.")[lang],
    }
    validate_result(message, result)
    return result

def validate_result(message: str, result: dict) -> None:
    """Reject ungrounded quotes and unsupported verification claims."""
    if result["risk"] not in {"low", "medium", "high"}:
        raise ValueError("Invalid risk classification")
    if result["verification_status"] != "not_verified":
        raise ValueError("External verification is not available")
    indicators = result["indicators"]
    for item in indicators:
        if not item["evidence"] or item["evidence"] not in message:
            raise ValueError("Evidence must be an exact substring of the input")
        if item["category"] not in RULES:
            raise ValueError("Unknown indicator category")
    expected_risk = max((RULES[i["category"]][0] for i in indicators), key=("low","medium","high").index, default="low")
    if result["risk"] != expected_risk:
        raise ValueError("Risk is inconsistent with detected indicators")
    if not result["next_steps"]:
        raise ValueError("Missing recommendations")

def main():
    try:
        if len(sys.argv) > 1:
            message = " ".join(sys.argv[1:])
        else:
            print("Paste a job message. Finish with an empty line:", file=sys.stderr)
            lines = []
            while True:
                try:
                    line = input()
                except EOFError:
                    break
                if not line.strip():
                    break
                lines.append(line)
            message = "\n".join(lines)
        print(json.dumps(analyze_job(message), ensure_ascii=False, indent=2))
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        raise SystemExit(1)

if __name__ == "__main__":
    main()
