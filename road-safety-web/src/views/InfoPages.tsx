import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Accessibility,
  AlertTriangle,
  CheckCircle2,
  FileText,
  HelpCircle,
  Lock,
  PhoneCall,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { Alert, Breadcrumb, Card, StatusPill } from '../components/ui';
import { useTranslation } from '../i18n/useTranslation';

interface DocSection {
  title: string;
  body: ReactNode;
}

function PolicyNavigation({ active }: { active: 'help' | 'privacy' | 'terms' | 'accessibility' }) {
  const { language } = useTranslation();
  const isHi = language === 'hi';

  const links: Array<{ id: typeof active; to: string; label: string }> = [
    { id: 'help', to: '/help', label: isHi ? 'सहायता एवं आपातकालीन उपयोग' : 'Help & Emergency Guide' },
    { id: 'privacy', to: '/privacy', label: isHi ? 'गोपनीयता नीति' : 'Privacy Policy' },
    { id: 'terms', to: '/terms', label: isHi ? 'उपयोग की शर्तें' : 'Terms of Use' },
    { id: 'accessibility', to: '/accessibility', label: isHi ? 'सुगम्यता विवरण' : 'Accessibility Statement' },
  ];

  return (
    <nav
      aria-label={isHi ? 'सूचना एवं नीति पृष्ठ' : 'Information and policy pages'}
      className="flex flex-wrap gap-2"
    >
      {links.map((item) => (
        <Link
          key={item.id}
          to={item.to}
          aria-current={active === item.id ? 'page' : undefined}
          className={`inline-flex min-h-10 items-center rounded-[var(--radius-pill)] border px-3.5 py-1.5 text-xs font-bold transition ${
            active === item.id
              ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white'
              : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)]'
          }`}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

function GovDocLayout({
  active,
  breadcrumbLabel,
  title,
  subtitle,
  docRef,
  effectiveDate,
  icon,
  banner,
  sections,
}: {
  active: 'help' | 'privacy' | 'terms' | 'accessibility';
  breadcrumbLabel: string;
  title: string;
  subtitle: string;
  docRef: string;
  effectiveDate: string;
  icon: ReactNode;
  banner?: ReactNode;
  sections: DocSection[];
}) {
  const { language } = useTranslation();
  const isHi = language === 'hi';

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Breadcrumb
        items={[
          { label: isHi ? 'मुख्य पृष्ठ' : 'Home', to: '/' },
          { label: breadcrumbLabel },
        ]}
      />

      <PolicyNavigation active={active} />

      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-input)] bg-[var(--color-primary)]/10 text-[var(--color-primary)]">
              {icon}
            </div>
            <div>
              <h1 className="text-2xl font-bold text-[var(--color-text)] sm:text-3xl">{title}</h1>
              <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{subtitle}</p>
            </div>
          </div>
          <StatusPill label={docRef} tone="info" />
        </div>

        <div className="flex flex-wrap items-center gap-4 border-t border-[var(--color-border)] pt-3 text-xs text-[var(--color-text-secondary)]">
          <span>
            {isHi ? 'प्रभावी तिथि:' : 'Effective Date:'} <strong>{effectiveDate}</strong>
          </span>
          <span>
            {isHi ? 'प्रकाशक:' : 'Issued by:'}{' '}
            <strong>
              {isHi
                ? 'सड़क परिवहन एवं आपातकालीन चिकित्सा सेवा प्रभाग (ResQNet)'
                : 'Road Transport & Emergency Trauma Dispatch Division (ResQNet)'}
            </strong>
          </span>
        </div>
      </Card>

      {banner}

      <div className="space-y-4">
        {sections.map((section, idx) => (
          <Card key={section.title} className="space-y-3">
            <h2 className="flex items-baseline gap-2 text-lg font-bold text-[var(--color-text)]">
              <span className="text-sm font-extrabold text-[var(--color-primary)]">
                {String(idx + 1).padStart(2, '0')}.
              </span>
              <span>{section.title}</span>
            </h2>
            <div className="space-y-2.5 text-sm leading-relaxed text-[var(--color-text)]">
              {section.body}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function HelpPage() {
  const { language } = useTranslation();
  const isHi = language === 'hi';

  return (
    <GovDocLayout
      active="help"
      breadcrumbLabel={isHi ? 'सहायता' : 'Help'}
      title={isHi ? 'सहायता एवं आपातकालीन उपयोग मार्गदर्शिका' : 'Help & Emergency Usage Guide'}
      subtitle={
        isHi
          ? 'नागरिकों, एम्बुलेंस टीमों और नियंत्रण कक्ष कर्मचारियों के लिए चरण-दर-चरण निर्देश।'
          : 'Step-by-step operating guidance for citizens, ambulance crews, trauma volunteers, and control-room staff.'
      }
      docRef="GIGW-HELP-01"
      effectiveDate="18 Dec 2026"
      icon={<HelpCircle className="h-6 w-6" strokeWidth={1.75} />}
      banner={
        <Alert variant="danger" title={isHi ? 'तत्काल जीवन-संकट या इंटरनेट न होने पर' : 'Life-Threatening Emergency or No Internet'}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">
              {isHi
                ? 'यदि आपका मोबाइल डेटा काम नहीं कर रहा है या तुरंत वॉइस सहायता चाहिए, तो सीधे राष्ट्रीय आपातकालीन नंबर 112 पर कॉल करें।'
                : 'If mobile data is unavailable or you need immediate voice assistance, dial the National Emergency Number 112 directly.'}
            </p>
            <a
              href="tel:112"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-[var(--radius-input)] bg-[var(--color-sos)] px-4 py-2 text-xs font-bold text-white"
            >
              <PhoneCall className="h-3.5 w-3.5" strokeWidth={1.75} />
              {isHi ? '112 पर कॉल करें' : 'Dial 112 Now'}
            </a>
          </div>
        </Alert>
      }
      sections={[
        {
          title: isHi ? 'दुर्घटना की रिपोर्ट कैसे करें (बिना लॉगिन के)' : 'How to Report a Road Accident (Zero Login)',
          body: isHi ? (
            <ol className="list-decimal space-y-2 pl-5">
              <li>
                <strong>मुख्य पृष्ठ खोलें और GPS की पुष्टि करें:</strong> यदि ब्राउज़र स्थान की अनुमति मांगता है, तो Allow दबाएं। मानचित्र पिन को खींचकर या पास के लैंडमार्क का नाम चुनकर स्थान ठीक करें।
              </li>
              <li>
                <strong>"दुर्घटना की रिपोर्ट करें" दबाएं:</strong> एक टैप से नज़दीकी सत्यापित एम्बुलेंस और ट्रॉमा स्वयंसेवकों को तुरंत अलर्ट भेजा जाता है। कोई खाता या पासवर्ड आवश्यक नहीं है।
              </li>
              <li>
                <strong>वैकल्पिक विवरण बाद में जोड़ें:</strong> अलर्ट भेजने के बाद आप घायलों की संख्या, बेहोशी, आग/ईंधन रिसाव जैसी स्थिति या फोटो/वीडियो जोड़ सकते हैं ताकि एम्बुलेंस तैयार होकर आए।
              </li>
              <li>
                <strong>ऑफ़लाइन स्थिति में:</strong> नेटवर्क बंद होने पर भी SOS कतार में सुरक्षित रहता है और कनेक्शन आते ही स्वतः भेज दिया जाता है।
              </li>
            </ol>
          ) : (
            <ol className="list-decimal space-y-2 pl-5">
              <li>
                <strong>Open Home & confirm location:</strong> Allow browser GPS detection or drag the pin / pick a corridor landmark preset so dispatch receives accurate coordinates.
              </li>
              <li>
                <strong>Tap "Report an Accident":</strong> A single tap creates an incident and alerts nearby verified ambulances and trained volunteers without requiring login or sign-up.
              </li>
              <li>
                <strong>Add scene details afterwards:</strong> Once help is already dispatched, optionally submit injured count estimates, hazard flags (trapped, unconscious, fire, road blocked), or compressed media.
              </li>
              <li>
                <strong>Offline & 2G/3G resilience:</strong> If your connection drops, ResQNet queues the SOS request locally in your browser and retries automatically when connectivity returns.
              </li>
            </ol>
          ),
        },
        {
          title: isHi ? 'लाइव ट्रैकिंग और प्राथमिक सहायता नियम' : 'Live Status Tracking & First-Aid Safety',
          body: isHi ? (
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <strong>स्थिति समयरेखा:</strong> रिपोर्ट किया गया → अलर्ट भेजा गया → रिस्पॉन्डर ने स्वीकार किया → रास्ते में → घटनास्थल पर पहुँचे → समाप्त।
              </li>
              <li>
                <strong>प्राथमिक सहायता:</strong> जब तक आग या तत्काल विस्फोट का खतरा न हो, रीढ़/गर्दन की संभावित चोट वाले घायल को न हिलाएं। दोपहिया सवार के बेहोश होने पर हेलमेट न उतारें।
              </li>
            </ul>
          ) : (
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <strong>Live timeline stages:</strong> Reported → Alert Sent → Responder Accepted → En Route → Arrived → Closed, updated over WebSocket with automatic polling fallback.
              </li>
              <li>
                <strong>Scene safety reminders:</strong> Switch on vehicle hazard lights, keep onlookers at a safe distance, do not remove a two-wheeler helmet from an unconscious rider, and do not give water or food to severely injured victims.
              </li>
            </ul>
          ),
        },
        {
          title: isHi ? 'रिस्पॉन्डर और नियंत्रण कक्ष उपयोग' : 'For Ambulance Crews, Volunteers & Control Room',
          body: isHi ? (
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <strong>रिस्पॉन्डर पंजीकरण और सत्यापन:</strong> एम्बुलेंस या ट्रॉमा स्वयंसेवक "यूनिट पंजीकृत करें" से विवरण सबमिट कर सकते हैं। लाइव अलर्ट प्राप्त करने से पहले नियंत्रण कक्ष व्यवस्थापक द्वारा सत्यापन (VERIFIED) आवश्यक है।
              </li>
              <li>
                <strong>वेव डिस्पैच (Wave 0 → 1 → 2):</strong> सिस्टम पहले निकटतम उपलब्ध एम्बुलेंस को अलर्ट करता है और स्वीकृति न मिलने पर अगले वेव में दायरा व प्रशिक्षित स्वयंसेवकों को जोड़ता है।
              </li>
              <li>
                <strong>परमाणु स्वीकृति (Atomic Accept):</strong> एक केस एक समय में केवल एक ही यूनिट स्वीकार कर सकती है। यदि दूसरी यूनिट पहले स्वीकार कर लेती है, तो स्क्रीन पर स्पष्ट सूचना दिखती है।
              </li>
            </ul>
          ) : (
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <strong>Responder onboarding:</strong> Ambulance crews and trauma volunteers can register via the Responder portal. Units stay in <em>PENDING</em> state until verified by an Operations Admin.
              </li>
              <li>
                <strong>Wave 0–2 escalation:</strong> Alerts notify the closest verified units first, expanding radius and including trained trauma volunteers in subsequent waves if unclaimed.
              </li>
              <li>
                <strong>Atomic case acceptance:</strong> Only one unit can claim an incident (`409 CONFLICT` prevents double dispatch). Once assigned, exact coordinates and navigation links unlock for the active responder.
              </li>
            </ul>
          ),
        },
        {
          title: isHi ? 'अक्सर पूछे जाने वाले प्रश्न (FAQ)' : 'Frequently Asked Questions',
          body: (
            <div className="space-y-3">
              <div>
                <p className="font-bold">
                  {isHi
                    ? 'क्या मदद करने वाले राहगीर (Good Samaritan) को अपना नंबर देना अनिवार्य है?'
                    : 'Is a bystander required to share their phone number or identity?'}
                </p>
                <p className="text-[var(--color-text-secondary)]">
                  {isHi
                    ? 'नहीं। कॉल-बैक फ़ोन नंबर पूरी तरह वैकल्पिक है और केवल आपकी सहमति से असाइन किए गए रिस्पॉन्डर को दिखता है।'
                    : 'No. Callback phone numbers are completely optional and are shared only when explicit consent is checked.'}
                </p>
              </div>
              <div>
                <p className="font-bold">
                  {isHi
                    ? 'फोटो या वीडियो अपलोड विफल होने पर क्या एम्बुलेंस अलर्ट रुक जाता है?'
                    : 'Does a failed photo/video upload delay ambulance dispatch?'}
                </p>
                <p className="text-[var(--color-text-secondary)]">
                  {isHi
                    ? 'नहीं। डिस्पैच पहले ही शुरू हो चुका होता है। आप किसी भी समय "पुनः प्रयास करें" दबा सकते हैं या मीडिया के बिना जारी रख सकते हैं।'
                    : 'Never. Dispatch begins immediately on SOS submission; media upload runs separately and can be retried without affecting responder routing.'}
                </p>
              </div>
            </div>
          ),
        },
      ]}
    />
  );
}

export function PrivacyPage() {
  const { language } = useTranslation();
  const isHi = language === 'hi';

  return (
    <GovDocLayout
      active="privacy"
      breadcrumbLabel={isHi ? 'गोपनीयता नीति' : 'Privacy Policy'}
      title={isHi ? 'गोपनीयता एवं डेटा सुरक्षा नीति' : 'Privacy & Data Protection Policy'}
      subtitle={
        isHi
          ? 'सड़क दुर्घटना डेटा न्यूनतमकरण, स्थान मास्किंग और मीडिया सुरक्षा मानक।'
          : 'Data minimization, coordinate masking, scoped tokens, and role-based access rules governing ResQNet.'
      }
      docRef="GIGW-PRIV-02"
      effectiveDate="18 Dec 2026"
      icon={<Lock className="h-6 w-6" strokeWidth={1.75} />}
      banner={
        <Alert variant="info" title={isHi ? 'गोपनीयता-प्रथम आपातकालीन डिज़ाइन' : 'Privacy-by-Design Guarantee'}>
          {isHi
            ? 'सटीक GPS निर्देशांक और संपर्क नंबर केवल असाइन की गई एम्बुलेंस/स्वयंसेवक को सक्रिय मिशन के दौरान दिखते हैं और केस बंद होने पर स्वतः छिपा (mask) दिए जाते हैं।'
            : 'Exact crash GPS coordinates and optional bystander callback numbers are visible only to the assigned responder during an active mission and are masked automatically once the incident closes.'}
        </Alert>
      }
      sections={[
        {
          title: isHi ? 'एकत्रित जानकारी और उद्देश्य सीमा' : 'Information Collected & Purpose Limitation',
          body: isHi ? (
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <strong>घटना डेटा:</strong> अनुमानित व सटीक निर्देशांक, H3 ग्रिड सेल, घायलों की अनुमानित संख्या, दृश्य खतरे, और वैकल्पिक फोटो/वीडियो। इसका उपयोग केवल एम्बुलेंस रूटिंग और अस्पताल/ट्रॉमा तैयारी के लिए किया जाता है।
              </li>
              <li>
                <strong>राहगीर टोकन:</strong> प्रत्येक रिपोर्ट के लिए एक अलग <code>bystanderToken</code> ब्राउज़र सत्र में सहेजा जाता है ताकि केवल वही रिपोर्ट ट्रैक या अपडेट की जा सके; URL में कोई टोकन नहीं रखा जाता।
              </li>
              <li>
                <strong>रिस्पॉन्डर विवरण:</strong> नाम/कॉलसाइन, फ़ोन, वाहन पंजीकरण संख्या, लाइसेंस/प्रमाणपत्र आईडी और लाइव टेलीमेट्री केवल सत्यापन और डिस्पैच समन्वय के लिए उपयोग होते हैं।
              </li>
            </ul>
          ) : (
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <strong>Incident telemetry:</strong> Crash coordinates, H3 resolution-8 zone ID, estimated casualty count, hazard flags, and optional scene media — collected solely for emergency dispatch and trauma triage.
              </li>
              <li>
                <strong>Scoped bystander token:</strong> Submitting an SOS stores an incident-scoped <code>bystanderToken</code> locally so only that report can be updated or tracked; tokens are never placed in URL query strings.
              </li>
              <li>
                <strong>Responder credentials:</strong> Unit callsign, phone number, license/certificate ID, vehicle registration, and heartbeat coordinates — used strictly for verification and nearest-unit routing.
              </li>
            </ul>
          ),
        },
        {
          title: isHi ? 'भूमिका-आधारित दृश्यता मैट्रिक्स' : 'Role-Based Data Visibility Matrix',
          body: (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)]">
                    <th className="p-2.5 font-bold">{isHi ? 'डेटा क्षेत्र' : 'Data Element'}</th>
                    <th className="p-2.5 font-bold">{isHi ? 'राहगीर (सार्वजनिक)' : 'Bystander'}</th>
                    <th className="p-2.5 font-bold">{isHi ? 'असाइन रिस्पॉन्डर' : 'Assigned Responder'}</th>
                    <th className="p-2.5 font-bold">{isHi ? 'नियंत्रण कक्ष' : 'Ops Control Room'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  <tr>
                    <td className="p-2.5 font-semibold">{isHi ? 'सटीक GPS निर्देशांक' : 'Exact GPS Coordinates'}</td>
                    <td className="p-2.5">{isHi ? 'मास्क किया हुआ' : 'Masked / Approximate'}</td>
                    <td className="p-2.5">{isHi ? 'केवल सक्रिय मिशन में' : 'Active Mission Only'}</td>
                    <td className="p-2.5">{isHi ? 'सक्रिय डिस्पैच के दौरान' : 'Active Dispatch Scope'}</td>
                  </tr>
                  <tr>
                    <td className="p-2.5 font-semibold">{isHi ? 'कॉल-बैक फ़ोन नंबर' : 'Callback Phone'}</td>
                    <td className="p-2.5">{isHi ? 'सार्वजनिक रूप से छिपा' : 'Hidden in Status API'}</td>
                    <td className="p-2.5">{isHi ? 'केवल सहमति व सक्रिय केस पर' : 'Consent + Active Only'}</td>
                    <td className="p-2.5">{isHi ? 'ऑडिट नीति के अनुसार' : 'Policy Governed'}</td>
                  </tr>
                  <tr>
                    <td className="p-2.5 font-semibold">{isHi ? 'रिस्पॉन्डर व्यक्तिगत फ़ोन' : 'Responder Personal Phone'}</td>
                    <td className="p-2.5">{isHi ? 'कभी साझा नहीं' : 'Never Exposed'}</td>
                    <td className="p-2.5">{isHi ? 'केवल स्वयं का प्रोफ़ाइल' : 'Own Profile Only'}</td>
                    <td className="p-2.5">{isHi ? 'सत्यापन रिकॉर्ड' : 'Verification Admin'}</td>
                  </tr>
                  <tr>
                    <td className="p-2.5 font-semibold">{isHi ? 'दृश्य फोटो / वीडियो' : 'Scene Media'}</td>
                    <td className="p-2.5">{isHi ? 'केवल अपलोड पुष्टि' : 'Upload Status Only'}</td>
                    <td className="p-2.5">{isHi ? 'अल्पकालिक साइन्ड URL' : 'Short-Lived Signed URL'}</td>
                    <td className="p-2.5">{isHi ? 'अल्पकालिक साइन्ड URL' : 'Short-Lived Signed URL'}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          ),
        },
        {
          title: isHi ? 'स्वचालित डेटा मास्किंग और भंडारण' : 'Automatic Masking, Signed Media & Local Storage',
          body: isHi ? (
            <p>
              जब कोई घटना <strong>ARRIVED → CLOSED</strong> या <strong>CANCELLED</strong> स्थिति में पहुँचती है, तो संवेदनशील विवरणों तक पहुंच स्वतः समाप्त हो जाती है। अपलोड किया गया मीडिया निजी ऑब्जेक्ट स्टोरेज में रखा जाता है और केवल समयबद्ध साइन्ड URL से पढ़ा जाता है। ब्राउज़र में कोई अनावश्यक विज्ञापन या तृतीय-पक्ष ट्रैकिंग कुकी उपयोग नहीं होती।
            </p>
          ) : (
            <p>
              Sensitive incident details (exact coordinates, callback numbers, and signed media links) expire automatically once an incident transitions to <strong>CLOSED</strong> or <strong>CANCELLED</strong>. Uploaded media resides in private object storage accessed strictly via expiring signed URLs. ResQNet uses no advertising trackers or third-party behavioral analytics cookies.
            </p>
          ),
        },
      ]}
    />
  );
}

export function TermsPage() {
  const { language } = useTranslation();
  const isHi = language === 'hi';

  return (
    <GovDocLayout
      active="terms"
      breadcrumbLabel={isHi ? 'उपयोग की शर्तें' : 'Terms of Use'}
      title={isHi ? 'सेवा की शर्तें एवं वैधानिक अस्वीकरण' : 'Terms of Use & Statutory Guidelines'}
      subtitle={
        isHi
          ? 'ResQNet आपातकालीन डिस्पैच पोर्टल के उपयोग, उत्तरदायित्व और सेवा निरंतरता की शर्तें।'
          : 'Governing rules for lawful emergency reporting, responder conduct, and portal availability.'
      }
      docRef="GIGW-TERMS-03"
      effectiveDate="18 Dec 2026"
      icon={<Scale className="h-6 w-6" strokeWidth={1.75} />}
      sections={[
        {
          title: isHi ? 'आपातकालीन उद्देश्य एवं वास्तविक उपयोग' : 'Emergency Purpose & Prohibition of False Alerts',
          body: isHi ? (
            <p>
              ResQNet केवल वास्तविक सड़क दुर्घटनाओं में त्वरित चिकित्सा सहायता और यातायात समन्वय के लिए संचालित एक सार्वजनिक आपातकालीन सेवा है। जानबूझकर झूठी या भ्रामक रिपोर्ट भेजने से वास्तविक पीड़ितों की एम्बुलेंस में देरी होती है और इसे लागू कानूनों व दर-सीमा नियंत्रणों के अंतर्गत लॉग व अवरुद्ध किया जा सकता है।
            </p>
          ) : (
            <p>
              ResQNet is operated solely to coordinate rapid medical dispatch and scene safety for genuine road traffic emergencies. Deliberate false alarms divert life-saving ambulances away from critical victims and may be logged, rate-limited, and referred under applicable emergency-services regulations.
            </p>
          ),
        },
        {
          title: isHi ? 'राहगीर संरक्षण (Good Samaritan Principle)' : 'Good Samaritan Cooperation & Voluntary Aid',
          body: isHi ? (
            <p>
              दुर्घटना की सूचना देने वाले नागरिकों को बिना लॉगिन के रिपोर्ट करने की सुविधा दी जाती है। सहायता करने वाले नागरिकों से अनुरोध है कि वे केवल सुरक्षित दूरी से जानकारी साझा करें और स्वयं को किसी यातायात या अग्नि जोखिम में न डालें।
            </p>
          ) : (
            <p>
              Citizens reporting a crash may do so anonymously without creating an account. Bystanders are advised to ensure personal safety from oncoming traffic before approaching a crash site and to avoid moving victims with suspected spinal trauma unless there is an immediate hazard such as fire.
            </p>
          ),
        },
        {
          title: isHi ? 'सत्यापित रिस्पॉन्डर दायित्व' : 'Responder & Volunteer Responsibilities',
          body: isHi ? (
            <ul className="list-disc space-y-2 pl-5">
              <li>केवल वैध लाइसेंस/प्रशिक्षण प्रमाणपत्र वाले रिस्पॉन्डर ही सक्रिय ड्यूटी के लिए उपलब्ध (AVAILABLE) स्थिति चुनें।</li>
              <li>किसी केस को स्वीकार करने के बाद समय पर EN_ROUTE और ARRIVED स्थिति अपडेट करना आवश्यक है।</li>
              <li>राहगीर के संपर्क नंबर या घटनास्थल मीडिया को किसी अनधिकृत व्यक्ति या सोशल मीडिया पर साझा करना पूर्णतः प्रतिबंधित है।</li>
            </ul>
          ) : (
            <ul className="list-disc space-y-2 pl-5">
              <li>Responders and trauma volunteers must hold valid credentials and keep their availability status accurate in real time.</li>
              <li>Accepted dispatches require prompt progression updates (En Route, Arrived, Closed) so the control room can rebalance grid coverage.</li>
              <li>Sharing victim details, scene media, or bystander callback numbers outside authorized emergency response channels is strictly prohibited.</li>
            </ul>
          ),
        },
        {
          title: isHi ? 'सेवा उपलब्धता एवं 112 बैकअप' : 'Network Dependency & 112 Fallback Disclaimer',
          body: isHi ? (
            <p>
              डिजिटल डिस्पैच नेटवर्क, GPS और मोबाइल कनेक्टिविटी पर निर्भर करता है। यदि इंटरनेट या ब्राउज़र स्थान सेवा उपलब्ध नहीं है, तो उपयोगकर्ताओं को तुरंत राष्ट्रीय आपातकालीन हेल्पलाइन <strong>112</strong> पर कॉल करना चाहिए।
            </p>
          ) : (
            <p>
              Digital dispatch depends on cellular data, GPS accuracy, and device battery. In areas of poor network coverage or during severe emergencies, callers should immediately dial <strong>112</strong> for direct voice dispatch.
            </p>
          ),
        },
      ]}
    />
  );
}

export function AccessibilityPage() {
  const { language } = useTranslation();
  const isHi = language === 'hi';

  const features = isHi
    ? [
        'मुख्य सामग्री पर सीधे जाने के लिए "Skip to main content" कीबोर्ड लिंक।',
        'शीर्ष पट्टी से तुरंत द्विभाषी स्विच (English / हिन्दी)।',
        'पाठ का आकार बदलने के लिए A- / A / A+ नियंत्रण (15px से 18px बेस स्केल)।',
        'तीन डिस्प्ले मोड: सामान्य (Light), डार्क (Dark), तथा उच्च-कॉन्ट्रास्ट (High Contrast)।',
        'न्यूनतम 48px स्पर्श लक्ष्य (touch targets) ताकि आपातकालीन स्थिति में मोबाइल पर गलती न हो।',
        'स्क्रीन रीडर के लिए ARIA लाइव क्षेत्र (live tracking और स्थिति अपडेट के लिए)।',
        'prefers-reduced-motion सेटिंग का पूर्ण सम्मान (पृष्ठभूमि और बटन एनीमेशन स्वचालित रूप से कम हो जाते हैं)।',
      ]
    : [
        'Keyboard-accessible "Skip to main content" anchor at the very top of every route.',
        'One-click bilingual toggle (English / हिन्दी) across navigation, SOS controls, and guidance.',
        'Persistent text-size controls (A- / A / A+) adjusting base typography cleanly without horizontal overflow.',
        'Three display themes: Warm Government Light, Dark Mode, and WCAG High-Contrast Mode.',
        'Minimum 48px interactive touch targets on primary SOS, triage, and responder accept/decline controls.',
        'ARIA live regions (`aria-live="polite"` / `"assertive"`) announcing GPS locks, status changes, and queue updates.',
        'Full support for OS `prefers-reduced-motion`, disabling moving backdrop lines and pulse rings when requested.',
      ];

  return (
    <GovDocLayout
      active="accessibility"
      breadcrumbLabel={isHi ? 'सुगम्यता विवरण' : 'Accessibility Statement'}
      title={isHi ? 'सुगम्यता विवरण (GIGW 3.0 एवं WCAG 2.1 AA)' : 'Accessibility Statement (GIGW 3.0 & WCAG 2.1 AA)'}
      subtitle={
        isHi
          ? 'सभी नागरिकों और आपातकालीन कर्मियों के लिए समावेशी और बाधा-मुक्त वेब उपयोग।'
          : 'Commitment to inclusive, stress-resilient emergency access across desktop, mobile, and assistive technologies.'
      }
      docRef="GIGW-A11Y-04"
      effectiveDate="18 Dec 2026"
      icon={<Accessibility className="h-6 w-6" strokeWidth={1.75} />}
      banner={
        <Alert variant="success" title={isHi ? 'अनुपालन स्तर: WCAG 2.1 AA / GIGW 3.0' : 'Target Conformance: WCAG 2.1 Level AA & GIGW 3.0'}>
          {isHi
            ? 'यह पोर्टल कीबोर्ड-ओनली नेविगेशन, उच्च रंग कॉन्ट्रास्ट (न्यूनतम 4.5:1) और स्क्रीन रीडर संगतता के साथ बनाया गया है।'
            : 'ResQNet is engineered for full keyboard operability, minimum 4.5:1 text contrast, semantic landmarks, and assistive screen-reader compatibility.'}
        </Alert>
      }
      sections={[
        {
          title: isHi ? 'निर्मित सुगम्यता सुविधाएँ' : 'Built-In Accessibility Features',
          body: (
            <ul className="space-y-2">
              {features.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-success)]" strokeWidth={1.75} />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          ),
        },
        {
          title: isHi ? 'कीबोर्ड नेविगेशन शॉर्टकट' : 'Keyboard Navigation Guide',
          body: (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)]">
                    <th className="p-2.5 font-bold">{isHi ? 'कुंजी (Key)' : 'Key / Shortcut'}</th>
                    <th className="p-2.5 font-bold">{isHi ? 'कार्य' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  <tr>
                    <td className="p-2.5 font-mono font-bold">Tab / Shift + Tab</td>
                    <td className="p-2.5">{isHi ? 'बटन, लिंक और फ़ॉर्म फ़ील्ड के बीच आगे/पीछे जाएँ' : 'Move forward or backward across buttons, links, and inputs'}</td>
                  </tr>
                  <tr>
                    <td className="p-2.5 font-mono font-bold">Enter / Space</td>
                    <td className="p-2.5">{isHi ? 'सक्रिय बटन, विकल्प या SOS क्रिया चलाएँ' : 'Activate focused buttons, quick-select tiles, or controls'}</td>
                  </tr>
                  <tr>
                    <td className="p-2.5 font-mono font-bold">Escape</td>
                    <td className="p-2.5">{isHi ? 'खुलने वाले डायलॉग या ओवरले बंद करें' : 'Close open modal dialogs or focus overlays'}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          ),
        },
        {
          title: isHi ? 'ज्ञात मानचित्र सीमा एवं वैकल्पिक पहुँच' : 'Interactive Map Alternative & Support',
          body: (
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warning)]" strokeWidth={1.75} />
              <p>
                {isHi
                  ? 'इंटरैक्टिव टाइल मानचित्र दृष्टिबाधित उपयोगकर्ताओं के लिए सीधे सुलभ नहीं हो सकते; इसलिए दुर्घटना स्थान चुनने के लिए मानचित्र के साथ-साथ टेक्स्ट लैंडमार्क खोज, GPS निर्देशांक रीडआउट और स्थिति समयरेखा हमेशा उपलब्ध रहती है।'
                  : 'Visual map canvases may not convey full spatial layout to screen readers. Therefore, ResQNet always provides accessible text landmark search, live GPS coordinate readouts, structured incident queues, and CSV analytics export alongside every map.'}
              </p>
            </div>
          ),
        },
      ]}
    />
  );
}

export const INFO_DOC_ICONS = {
  FileText,
  ShieldCheck,
};
