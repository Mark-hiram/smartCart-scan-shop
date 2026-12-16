// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  FileText,
  Ban,
  Mail,
  Scale,
  Database,
  Lock,
  Users,
  Clock,
  Cookie,
  MapPin,
} from 'lucide-react';
import { useTranslation } from '../utils/i18n';
import { LEGAL_CONFIG, getCopyrightLine } from '../config/legal';
import { PortalBackgroundImage } from '../components/PortalBackgroundImage';

// IMPORTANT PLACEHOLDER COMMENT:
// The Privacy Notice and Terms of Use copy below are drafted for operational clarity and
// Kenya Data Protection Act 2019 alignment, and MUST be reviewed and approved by a qualified
// Kenyan lawyer (Advocate of the High Court of Kenya) before public launch.

interface LegalDocumentViewProps {
  mode: 'privacy' | 'terms';
  onBackHome: () => void;
  onSwitchDocument: (doc: 'privacy' | 'terms') => void;
}

export const LegalDocumentView: React.FC<LegalDocumentViewProps> = ({
  mode,
  onBackHome,
  onSwitchDocument,
}) => {
  const { language, t } = useTranslation();
  const isSw = language === 'sw';
  const copyrightLine = getCopyrightLine(language);
  const version =
    mode === 'privacy' ? LEGAL_CONFIG.privacyVersion : LEGAL_CONFIG.termsVersion;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition shadow-xs"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{t.backToApp}</span>
        </button>

        <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => onSwitchDocument('privacy')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              mode === 'privacy'
                ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
            }`}
          >
            {t.privacyNoticeLink}
          </button>
          <button
            type="button"
            onClick={() => onSwitchDocument('terms')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              mode === 'terms'
                ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
            }`}
          >
            {t.termsOfUseLink}
          </button>
        </div>
      </div>

      {/* Header Banner */}
      <section className="portal-banner-surface relative overflow-hidden rounded-3xl p-6 sm:p-8 shadow-lg">
        <PortalBackgroundImage portal="shopper" variant="banner" />
        <div className="relative z-10 space-y-2">
          <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-white/15 text-white">
            {mode === 'privacy' ? t.privacyNoticeLink : t.termsOfUseLink}
          </span>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
            {mode === 'privacy'
              ? isSw
                ? 'Ilani ya Faragha ya Smart Cart'
                : 'Smart Cart Privacy Notice'
              : isSw
              ? 'Masharti ya Matumizi ya Smart Cart'
              : 'Smart Cart Terms of Use'}
          </h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-emerald-100">
            <span>
              {t.legalLastUpdatedLabel}:{' '}
              <strong className="text-white tabular-nums">{LEGAL_CONFIG.lastUpdated}</strong>
            </span>
            <span>
              {t.legalVersionLabel}:{' '}
              <strong className="text-white font-mono tabular-nums">v{version}</strong>
            </span>
            <span>
              {t.legalOwnerLabel}: <strong className="text-white">{LEGAL_CONFIG.ownerName}</strong>
            </span>
          </div>
          <p className="text-xs text-emerald-50/90">{copyrightLine}</p>
        </div>
      </section>

      {/* Lawyer Review Placeholder Notice & No-Payment Declaration */}
      <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
        {t.legalDraftReviewNote}
      </div>

      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900 shadow-xs flex items-start gap-3">
        <Ban className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
        <div className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed space-y-1">
          <p className="font-bold text-slate-900 dark:text-white">{t.noPaymentTitle}</p>
          <p>
            {isSw
              ? 'Smart Cart haipokei, haichakati, wala haihifadhi malipo yoyote, nambari za kadi, au PIN za M-Pesa. Malipo yote hufanyika moja kwa moja kwa keshia kwenye kaunta ya duka kuu.'
              : 'Smart Cart does not process, collect, or store any payments, card details, or M-Pesa PINs. All payments happen directly at the supermarket till with the cashier.'}
          </p>
        </div>
      </div>

      {mode === 'privacy' ? (
        <div className="space-y-4">
          {/* 1. Who runs Smart Cart */}
          <section className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{isSw ? '1. Nani Anaendesha Smart Cart' : '1. Who Runs Smart Cart'}</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {isSw
                ? `Jukwaa la Smart Cart linaendeshwa na ${LEGAL_CONFIG.ownerName} ("sisi"). Kwa maswali yoyote ya faragha au ulinzi wa data, wasiliana nasi kupitia ${LEGAL_CONFIG.contactEmail} au ${LEGAL_CONFIG.supportPhone}.`
                : `Smart Cart is operated by ${LEGAL_CONFIG.ownerName} ("we", "us"). For any privacy or data protection questions, contact us at ${LEGAL_CONFIG.contactEmail} or ${LEGAL_CONFIG.supportPhone}.`}
            </p>
          </section>

          {/* 2. Data we collect */}
          <section className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Database className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{isSw ? '2. Data Tunazokusanya' : '2. Data We Collect'}</span>
            </h2>
            <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed list-disc pl-5">
              <li>
                {isSw
                  ? 'Taarifa za akaunti: jina kamili, anwani ya barua pepe, nambari ya simu, tarehe/toleo la kukubali masharti, na bajeti ya kawaida ya ununuzi (ukichagua kuweka).'
                  : 'Account details: full name, email address, phone number, legal consent timestamp/version, and optional default budget.'}
              </li>
              <li>
                {isSw
                  ? 'Historia ya ununuzi na matoroli: orodha za ununuzi, bidhaa zilizochanganuliwa, tawi la duka ulilochagua, jumla ya thamani ya toroli (KES), na risiti za uthibitishaji wa keshia.'
                  : 'Shopping and cart history: shopping lists, scanned items, chosen supermarket branch, cart totals in KES, and cashier verification receipts.'}
              </li>
              <li>
                {isSw
                  ? 'Pointi za uaminifu na zawadi: pointi ulizopata, ulizotumia, na maagizo ya zawadi za uaminifu.'
                  : 'Loyalty points: points earned, redeemed, ledger balances, and merchandise reward requests.'}
              </li>
              <li>
                {isSw
                  ? 'Kumbukumbu za kifaa na usalama wa kuingia: tokeni za kikao, majaribio yaliyoshindwa ya kuingia, kufungiwa kwa muda kwa usalama, na kumbukumbu za ukaguzi.'
                  : 'Device and sign-in security logs: session tokens, failed sign-in attempt counts, temporary account lockouts, rate-limit events, and security audit logs.'}
              </li>
              <li>
                {isSw
                  ? 'Maombi ya usajili wa maduka makuu (wamiliki pekee): jina la biashara iliyosajiliwa, aina ya biashara, nambari ya usajili (BRS), KRA PIN, kibali cha biashara (Single Business Permit), mwaka wa kuanza, anwani ya makao makuu, nafasi ya mwombaji, nambari ya Kitambulisho cha Taifa au Pasipoti (iliyosimbwa kwa fiche), nyaraka za hiari za biashara (PDF/JPG/PNG), na anwani au viwianishi vya GPS vya tawi.'
                  : 'Supermarket chain applications (store owners only): registered business name, business type, registration number, KRA PIN, Single Business Permit number, year started, head office address, applicant role, National ID or passport number (encrypted), optional business verification documents (PDF/JPG/PNG), and branch coordinates.'}
              </li>
              <li>
                {isSw
                  ? 'Mahali pa matawi ya duka na wateja: viwianishi vya GPS vya tawi hukusanywa tu mmiliki anapobonyeza kitufe cha eneo ili kuwaonyesha wateja matawi yaliyo karibu; anwani ya mtaa/mji inaweza kujazwa kwa kutumia huduma ya ramani (OpenStreetMap Nominatim) wakati huo tu. Eneo la mteja mwenyewe halihifadhiwi kamwe kwenye seva.'
                  : 'Store branch and shopper locations: supermarket branch GPS coordinates are captured only when an applicant or owner taps the location button, and coordinates are sent to OpenStreetMap Nominatim only on tap to auto-fill city/street fields. Shop branch locations are business data and may be shown to shoppers; a shopper’s own location is used on the device only when searching nearest branches and is never stored on our server.'}
              </li>
              <li>
                {isSw
                  ? 'Ripoti za msimbo pau unaokosekana: mteja anaporipoti bidhaa isiyopatikana dukani, tunahifadhi msimbo pau, tawi la duka, idadi ya marudio, tarehe ya mwisho, na maelezo mafupi ya hiari (hadi herufi 200) ili mmiliki wa tawi aweze kuongeza bidhaa hiyo. Taarifa za mteja aliyeripoti hazionyeshwi kwa wateja wengine wala kwa wamiliki.'
                  : 'Missing-barcode reports: when you tap "Tell the shop" for an unscanned barcode, we store the barcode, store branch, repeat counter, timestamp, and your optional short note (up to 200 characters) so the branch team can add the product. Other shoppers cannot see your reports, and owners only see aggregated branch alerts without your identity.'}
              </li>
              <li>
                {isSw
                  ? 'Toroli ya Pamoja ya Familia (Shared Family Cart): unapounda au kujiunga na toroli ya pamoja ukitumia msimbo wa mwaliko wa saa 2, wanachama waliothibitishwa katika toroli hiyo (hadi wateja 5) wanaona bidhaa za toroli na jina la kwanza au jina la utani la aliyeongeza kila bidhaa, pamoja na arifa fupi za kujiunga au kuondoka. Nambari za simu na barua pepe hazishirikiwi kamwe kwa wanachama wengine, na pointi za uaminifu huenda kwa mmiliki wa toroli pekee.'
                  : 'Shared Family Carts: when you invite or join a shared cart using a 2-hour invite code, signed-in members of that cart (up to 5 shoppers) can see the cart items, each person’s first name or nickname next to items they added, and brief join/leave notices. Email addresses and phone numbers are never shared with other cart members, and loyalty points accrue solely to the cart owner.'}
              </li>
              <li>
                {isSw
                  ? 'Ukaguzi wa bahati nasibu wa toroli (Random cart audit): baadhi ya maduka hufanya ukaguzi mfupi wa bahati nasibu wa bidhaa zilizomo ndani ya toroli kwenye keshia. Seva huchagua na kuhifadhi matokeo ya ukaguzi (inalingana, bidhaa zilizopungua au zilizozidi, na maelezo mafupi ya hiari ya keshia) kwa usalama wa duka na kuthibitisha pointi za uaminifu. Bei za bidhaa hazibadilishwi kiotomatiki, na wateja hawaambiwi mapema ni toroli gani zitakaguliwa.'
                  : 'Random cart audits: participating stores may run random physical spot-checks on selected carts at the till. The server stores whether a cart was audited and the cashier’s physical-count outcome (matches, missing items, or extra items, plus a short note) to protect stock accuracy and hold loyalty points on mismatches until confirmed by a cashier or owner. Prices are never changed automatically, and shoppers are not told in advance which carts are selected.'}
              </li>
              <li>
                {isSw
                  ? 'Taarifa za Tawi na Kushiriki kupitia WhatsApp / PDF: wamiliki wa maduka huweka saa za kazi za tawi, sikukuu, simu, anwani, huduma za duka na matangazo mafupi yanayopatikana kwa wateja wa duka hilo. Unapochagua "Shiriki kwenye WhatsApp" au "Hifadhi risiti kama PDF", kifaa chako hutengeneza maandishi ya orodha au faili ya PDF moja kwa moja kwenye kifaa chako; WhatsApp hushiriki bidhaa, idadi, jumla ya KES na tawi pekee bila nambari yako ya simu, barua pepe, au pointi za uaminifu (na msimbo wa toroli huwekwa tu ukiwasha chaguo hilo).'
                  : 'Branch store info, WhatsApp sharing, and PDF receipts: store owners publish branch opening hours, holiday closures, phone numbers, addresses, services, and short notices shown to shoppers of that chain. When you choose "Share on WhatsApp" or "Save receipt as PDF", the summary or PDF file is built directly on your device without processing payments; WhatsApp shares never include your email, phone number, or loyalty balance, and exclude your cart code unless you explicitly opt in.'}
              </li>
            </ul>
          </section>

          {/* 3. Why & Legal Basis */}
          <section className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Scale className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{isSw ? '3. Sababu na Msingi wa Kisheria' : '3. Why We Collect It & Legal Basis'}</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {isSw
                ? 'Tunatumia data yako kuendesha uchanganuzi wa bidhaa dukani, kuhesabu bei na ofa za tawi, kudhibiti orodha zako, kutoa pointi za uaminifu, kulinda akaunti yako dhidi ya ulaghai, na kusaidia maombi ya kuweka upya nenosiri. Kwa waombaji wa maduka makuu, taarifa za biashara, kitambulisho, na nyaraka hutumika kuthibitisha kuwa duka ni halali na lina mwakilishi aliyeidhinishwa kabla ya kufungua huduma, na eneo la tawi husaidia wateja kupata duka sahihi. Msingi wa kisheria chini ya Sheria ya Ulinzi wa Data ya Kenya (2019) ni idhini yako ya wazi unapojisajili na utekelezaji wa huduma unayoomba.'
                : 'We process your data to run in-store barcode scanning, calculate locked branch prices and promotions, sync your shopping lists, award loyalty points, prevent fraud/unauthorized access, and handle password resets. For supermarket applicants, business details, National ID/passport numbers, and uploaded documents are processed solely to verify real businesses and authorised signatories before activating a store chain, while branch locations help shoppers find verified stores. Our lawful bases under the Kenya Data Protection Act, 2019 are your explicit consent when signing up and service delivery (performance of the service you requested).'}
            </p>
          </section>

          {/* 4. Who Sees Data & Retention */}
          <section className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{isSw ? '4. Nani Anaona Data Yako na Muda wa Kuhifadhi' : '4. Who Sees Your Data & Retention Periods'}</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {isSw
                ? 'Msimbo wa toroli yako na bidhaa zilizochanganuliwa huonekana na duka kuu ulilochagua ili keshia ahakiki toroli kwenye kaunta (wamiliki wa maduka huona takwimu za jumla bila majina ya wateja, zikiwemo jumla za ukaguzi wa toroli kwa kila tawi na keshia), pamoja na msimamizi wa mfumo wa Smart Cart ambaye huona idadi za jumla za jukwaa pekee kwa msaada na usalama. Ikiwa unashiriki toroli ya familia, wanachama waalikwa huona bidhaa na jina la kwanza pekee bila anwani ya barua pepe au simu. Nambari za Kitambulisho/Pasipoti, nyaraka za biashara zilizopakiwa, na nambari za usajili wa kodi huonekana kwa Msimamizi Mkuu wa Jukwaa pekee na kamwe haziwekwi wazi kwa wateja au wafanyakazi. Taarifa za mahali pa tawi na saa za kufungua ni data ya biashara inayoweza kuonekana kwa wateja na zinaweza kuhaririwa au kufutwa na mmiliki wa duka. Hatuuzi wala kukodisha data yako binafsi kwa mtu yeyote.'
                : 'Only the supermarket you choose to shop with (so cashiers can verify your cart code and perform any random cart spot-check at the till, while owners view anonymised branch and cashier audit counts and aggregate totals only), any signed-in family members you explicitly invite to an active shared cart (who see items and first names only — never phone numbers or emails), and the Smart Cart platform administrator (who sees platform-level counts only, security, loyalty fulfillment, and support) can see relevant records. National ID/passport numbers, business registration/KRA/permit numbers, and uploaded verification documents are strictly restricted to the single Platform System Administrator and are encrypted at rest / stored privately — never shown to shoppers, staff, or other stores. Shop branch hours, services, notices, and locations are business data that may be shown to shoppers and can be edited or removed at any time by the store owner. We never sell your personal data.'}
            </p>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed flex items-start gap-2 pt-1">
              <Clock className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                {isSw
                  ? 'Muda wa kuhifadhi: Data ya akaunti huhifadhiwa mradi akaunti yako iko hai. Ukifuta akaunti yako, data binafsi huondolewa mara moja na historia ya matoroli hubadilishwa kuwa isiyomtambulisha mtu yeyote. Kwa maombi ya maduka makuu yaliyokataliwa, nyaraka zilizopakiwa na nambari za Kitambulisho/Pasipoti hufutwa kabisa baada ya siku 90. Kumbukumbu za usalama huhifadhiwa hadi miezi 12.'
                  : 'Retention periods: Account details remain while your account is active. When you delete your account, personal identifiers are erased immediately and historical cart/loyalty rows are anonymised. For rejected supermarket applications, uploaded verification documents and National ID/passport records are permanently deleted 90 days after rejection. Security logs are kept for up to 12 months.'}
              </span>
            </p>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed flex items-start gap-2 pt-1">
              <MapPin className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                {isSw
                  ? 'Udhibiti wa eneo la duka: Wamiliki wa maduka wanaweza kuhariri au kuondoa viwianishi vya matawi yao wakati wowote kupitia dashibodi ya mmiliki.'
                  : 'Branch location control: Supermarket owners can edit or clear their branch GPS coordinates at any time from the Owner Dashboard.'}
              </span>
            </p>
          </section>

          {/* 5. Rights under Kenya Data Protection Act 2019 */}
          <section className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Scale className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                {isSw
                  ? '5. Haki Zako Chini ya Sheria ya Ulinzi wa Data ya Kenya (2019)'
                  : '5. Your Rights Under the Kenya Data Protection Act, 2019'}
              </span>
            </h2>
            <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed list-disc pl-5">
              <li>
                {isSw
                  ? 'Haki ya kufikia data yako: Pakua nakala ya data yako (JSON) moja kwa moja kutoka kwa Akaunti na Faragha.'
                  : 'Right of access: Download a copy of all your own data in JSON format directly inside "Account & Privacy".'}
              </li>
              <li>
                {isSw
                  ? 'Haki ya kusahihisha na kufuta: Sasisha au futa akaunti yako kabisa kwa uthibitisho wa nenosiri ndani ya programu.'
                  : 'Right to correction & deletion: Request corrections or permanently delete your account inside "Account & Privacy" with password confirmation.'}
              </li>
              <li>
                {isSw
                  ? 'Haki ya kupinga uchakataji au kuondoa idhini wakati wowote.'
                  : 'Right to object to processing or withdraw consent at any time.'}
              </li>
              <li>
                {isSw
                  ? 'Haki ya kuwasilisha malalamiko kwa Ofisi ya Kamishna wa Ulinzi wa Data (Office of the Data Protection Commissioner - ODPC) nchini Kenya.'
                  : 'Right to lodge a complaint with the Office of the Data Protection Commissioner (ODPC) of Kenya (www.odpc.go.ke).'}
              </li>
            </ul>
          </section>

          {/* 6. Security, Children, Cookies/LocalStorage, Contact */}
          <section className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Lock className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                {isSw
                  ? '6. Usalama, Watoto, Hifadhi ya Kivinjari na Mawasiliano'
                  : '6. Security, Children, Local Storage & Contact'}
              </span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {isSw
                ? 'Usalama: Tunatumia usimbaji fiche wa nywila (scrypt na salt ya kipekee), utenganishaji mkali wa milango ya watumiaji, udhibiti wa kiwango cha maombi, na kumbukumbu za ukaguzi.'
                : 'Security measures: Passwords are protected using salted scrypt hashing, strict portal and branch access isolation, IP rate limiting, session expiration, and audit trails.'}
            </p>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {isSw
                ? 'Watoto: Smart Cart haikusudiwi kwa watoto walio chini ya miaka 18 bila idhini ya mzazi au mlezi.'
                : 'Children: Smart Cart is not intended for children under 18 years old without parent or guardian consent.'}
            </p>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed flex items-start gap-2">
              <Cookie className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                {isSw
                  ? 'Vidakuzi na Hifadhi ya Ndani: Tunatumia localStorage na IndexedDB kwa mahitaji muhimu tu (tokeni ya kuingia, lugha, mandhari, tawi ulilochagua, bidhaa zilizochanganuliwa hivi karibuni, na foleni ya nje ya mtandao). Hatutumii vidakuzi vya matangazo.'
                  : 'Cookies & local storage: We use essential browser localStorage and IndexedDB only to keep you signed in, remember your language, theme, selected branch, recent scans, and offline cart queue. We do not use advertising trackers.'}
              </span>
            </p>
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
              <Mail className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  {isSw ? 'Wasiliana Nasi Kuhusu Faragha:' : 'Contact Us About Privacy:'}
                </p>
                <a
                  href={`mailto:${LEGAL_CONFIG.contactEmail}`}
                  className="inline-block mt-0.5 font-mono font-bold text-emerald-700 dark:text-emerald-400 hover:underline break-all"
                >
                  {LEGAL_CONFIG.contactEmail}
                </a>
                <span className="mx-2">·</span>
                <span>{LEGAL_CONFIG.supportPhone}</span>
              </div>
            </div>
          </section>
        </div>
      ) : (
        <section className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {t.termsOfUseTitle}
            </h2>
          </div>

          <ul className="space-y-2.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed list-disc pl-5">
            <li>{t.termsAsIs}</li>
            <li>{t.termsLawfulUse}</li>
            <li>{t.termsNoPayment}</li>
            <li>
              {isSw
                ? 'Bei zinazolipwa kwenye kaunta zinathibitishwa kulingana na bei rasmi za tawi wakati wa kuchanganua na ukaguzi wa keshia.'
                : 'Final amounts payable at the till are confirmed using the branch’s locked server prices and cashier verification.'}
            </li>
            <li>{t.loyaltyTermNoCashValue}</li>
            <li>{t.loyaltyTermVerifiedOnly}</li>
            <li>{t.termsSuspension}</li>
            <li>
              {isSw
                ? `Masharti haya yanaongozwa na sheria za Jamhuri ya Kenya. Mawasiliano: ${LEGAL_CONFIG.contactEmail}.`
                : `These terms are governed by the laws of the Republic of Kenya. Inquiries: ${LEGAL_CONFIG.contactEmail}.`}
            </li>
          </ul>
        </section>
      )}
    </div>
  );
};
