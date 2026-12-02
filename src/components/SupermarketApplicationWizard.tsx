// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  FileUp,
  MapPin,
  ShieldCheck,
  Trash2,
  UserCheck,
  AlertCircle,
} from 'lucide-react';
import { ApplicantRole, ApplicationDocType, BusinessType } from '../types';
import { useTranslation } from '../utils/i18n';
import {
  evaluatePasswordStrength,
  normalizeKenyanPhone,
  validateBusinessRegNumber,
  validateKraPin,
  validateNationalIdOrPassport,
  validatePermitNumber,
} from '../utils/supermarketValidation';
import { BranchLocationPicker, BranchLocationValue } from './BranchLocationPicker';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png'];

interface SupermarketApplicationWizardProps {
  onSuccess: (message: string) => void;
  onCancelToLogin: () => void;
  onNavigateLegal: (path: '/privacy' | '/terms') => void;
}

export const SupermarketApplicationWizard: React.FC<SupermarketApplicationWizardProps> = ({
  onSuccess,
  onCancelToLogin,
  onNavigateLegal,
}) => {
  const { t, language } = useTranslation();
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Step 1: Business
  const [registeredBusinessName, setRegisteredBusinessName] = useState('');
  const [chainName, setChainName] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('limited_company');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [kraPin, setKraPin] = useState('');
  const [permitNumber, setPermitNumber] = useState('');
  const [yearStarted, setYearStarted] = useState(String(new Date().getFullYear()));
  const [branchCount, setBranchCount] = useState('1');
  const [headOfficeAddress, setHeadOfficeAddress] = useState('');
  const [initialProductCount, setInitialProductCount] = useState('');
  const [notes, setNotes] = useState('');

  // Step 2: Owner / Authorised person
  const [ownerName, setOwnerName] = useState('');
  const [applicantRole, setApplicantRole] = useState<ApplicantRole>('owner');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [nationalIdNumber, setNationalIdNumber] = useState('');

  // Step 3: Branch location
  const [firstBranchName, setFirstBranchName] = useState('');
  const [locationValue, setLocationValue] = useState<BranchLocationValue>({
    city: '',
    streetAddress: '',
    latitude: null,
    longitude: null,
    accuracy: null,
    source: null,
    timestamp: null,
  });

  // Step 4: Optional documents
  const [docs, setDocs] = useState<Partial<Record<ApplicationDocType, File>>>({});

  // Step 5: Account & Submit
  const [ownerPassword, setOwnerPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [declarationAccepted, setDeclarationAccepted] = useState(false);
  const [honeypotWebsite, setHoneypotWebsite] = useState('');

  const pwStrength = evaluatePasswordStrength(ownerPassword);
  const strengthLabel =
    pwStrength.labelKey === 'strong'
      ? t.passwordStrengthStrong
      : pwStrength.labelKey === 'good'
        ? t.passwordStrengthGood
        : pwStrength.labelKey === 'fair'
          ? t.passwordStrengthFair
          : t.passwordStrengthWeak;

  const stepsMeta = [
    { id: 1 as const, label: t.applyStepBusiness, icon: Building2 },
    { id: 2 as const, label: t.applyStepOwner, icon: UserCheck },
    { id: 3 as const, label: t.applyStepLocation, icon: MapPin },
    { id: 4 as const, label: t.applyStepDocuments, icon: FileUp },
    { id: 5 as const, label: t.applyStepAccount, icon: ShieldCheck },
  ];

  const handleFileChange = (docType: ApplicationDocType, file: File | null) => {
    setErrorMsg(null);
    if (!file) {
      setDocs((prev) => {
        const next = { ...prev };
        delete next[docType];
        return next;
      });
      return;
    }

    const lower = file.name.toLowerCase();
    const extOk = ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
    const mimeOk =
      !file.type ||
      ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'].includes(file.type.toLowerCase());
    if (!extOk || !mimeOk) {
      setErrorMsg(t.docInvalidTypeErr);
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setErrorMsg(t.docFileTooLargeErr);
      return;
    }
    setDocs((prev) => ({ ...prev, [docType]: file }));
  };

  const validateCurrentStep = (targetStep: 1 | 2 | 3 | 4 | 5): string | null => {
    const currentYear = new Date().getFullYear();

    if (targetStep === 1) {
      if (registeredBusinessName.trim().length < 2) {
        return 'Registered business name is required.';
      }
      if (chainName.trim().length < 2) {
        return 'Trading / supermarket chain name is required.';
      }
      if (!validateBusinessRegNumber(registrationNumber).valid) {
        return 'Please enter a valid Business Registration number (e.g. PVT-2023-12345).';
      }
      if (!validateKraPin(kraPin).valid) {
        return 'KRA PIN must be 11 characters starting with A or P (e.g. P051234567X).';
      }
      if (!validatePermitNumber(permitNumber).valid) {
        return 'Please enter a valid Single Business Permit number.';
      }
      const yr = Number(yearStarted);
      if (!Number.isInteger(yr) || yr < 1900 || yr > currentYear) {
        return `Year started must be between 1900 and ${currentYear}.`;
      }
      const bc = Number(branchCount);
      if (!Number.isInteger(bc) || bc < 1) {
        return 'Number of branches must be at least 1.';
      }
      if (headOfficeAddress.trim().length < 3) {
        return 'Head office physical address is required.';
      }
      return null;
    }

    if (targetStep === 2) {
      if (ownerName.trim().length < 2) {
        return 'Full name of the owner or authorised person is required.';
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contactEmail.trim())) {
        return 'Please enter a valid official email address.';
      }
      if (!normalizeKenyanPhone(contactPhone).valid) {
        return 'Please enter a valid Kenyan phone number (e.g. +254712345678).';
      }
      if (!validateNationalIdOrPassport(nationalIdNumber).valid) {
        return 'Please enter a valid National ID (6–10 digits) or Passport number.';
      }
      return null;
    }

    if (targetStep === 3) {
      if (!locationValue.city.trim()) {
        return 'Please enter the City / Region of your 1st branch.';
      }
      return null;
    }

    if (targetStep === 4) {
      return null; // All documents are optional
    }

    if (targetStep === 5) {
      if (ownerPassword.length < 8) {
        return 'Password must be at least 8 characters long.';
      }
      if (ownerPassword !== confirmPassword) {
        return 'Passwords do not match.';
      }
      if (!acceptedLegal) {
        return t.acceptLegalRequiredError;
      }
      if (!declarationAccepted) {
        return t.applicationDeclarationRequiredErr;
      }
      return null;
    }

    return null;
  };

  const handleNext = () => {
    setErrorMsg(null);
    const err = validateCurrentStep(step);
    if (err) {
      setErrorMsg(err);
      return;
    }
    setStep((prev) => (prev < 5 ? ((prev + 1) as 1 | 2 | 3 | 4 | 5) : prev));
  };

  const handleBack = () => {
    setErrorMsg(null);
    setStep((prev) => (prev > 1 ? ((prev - 1) as 1 | 2 | 3 | 4 | 5) : prev));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    for (const s of [1, 2, 3, 4, 5] as const) {
      const err = validateCurrentStep(s);
      if (err) {
        setErrorMsg(err);
        setStep(s);
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const hasFiles = Object.values(docs).some(Boolean);
      let res: Response;

      if (hasFiles) {
        const fd = new FormData();
        fd.append('verificationVersion', '2');
        fd.append('registeredBusinessName', registeredBusinessName.trim());
        fd.append('chainName', chainName.trim());
        fd.append('businessType', businessType);
        fd.append('registrationNumber', registrationNumber.trim());
        fd.append('kraPin', kraPin.trim());
        fd.append('permitNumber', permitNumber.trim());
        fd.append('yearStarted', yearStarted.trim());
        fd.append('branchCount', branchCount.trim());
        fd.append('headOfficeAddress', headOfficeAddress.trim());
        fd.append('initialProductCount', initialProductCount || '0');
        fd.append('notes', notes.trim());
        fd.append('ownerName', ownerName.trim());
        fd.append('applicantRole', applicantRole);
        fd.append('contactEmail', contactEmail.trim());
        fd.append('contactPhone', contactPhone.trim());
        fd.append('nationalIdNumber', nationalIdNumber.trim());
        fd.append('firstBranchName', firstBranchName.trim());
        fd.append('city', locationValue.city.trim());
        fd.append('streetAddress', locationValue.streetAddress.trim());
        if (locationValue.latitude !== null && locationValue.longitude !== null) {
          fd.append('latitude', String(locationValue.latitude));
          fd.append('longitude', String(locationValue.longitude));
          if (locationValue.accuracy !== null) {
            fd.append('locationAccuracyM', String(locationValue.accuracy));
          }
          if (locationValue.source) {
            fd.append('locationSource', locationValue.source);
          }
          if (locationValue.timestamp) {
            fd.append('locationCapturedAt', locationValue.timestamp);
          }
        }
        fd.append('password', ownerPassword);
        fd.append('language', language);
        fd.append('acceptedTerms', 'true');
        fd.append('acceptedPrivacy', 'true');
        fd.append('declarationAccepted', 'true');
        if (honeypotWebsite) fd.append('website', honeypotWebsite);

        (['business_registration', 'single_business_permit', 'kra_pin_certificate'] as ApplicationDocType[]).forEach(
          (docKey) => {
            const file = docs[docKey];
            if (file) fd.append(docKey, file);
          }
        );

        res = await fetch('/api/supermarket/apply', {
          method: 'POST',
          body: fd,
        });
      } else {
        const payload: Record<string, unknown> = {
          verificationVersion: 2,
          registeredBusinessName: registeredBusinessName.trim(),
          chainName: chainName.trim(),
          businessType,
          registrationNumber: registrationNumber.trim(),
          kraPin: kraPin.trim(),
          permitNumber: permitNumber.trim(),
          yearStarted: Number(yearStarted),
          branchCount: Number(branchCount),
          headOfficeAddress: headOfficeAddress.trim(),
          initialProductCount: initialProductCount ? parseInt(initialProductCount, 10) : 0,
          notes: notes.trim(),
          ownerName: ownerName.trim(),
          applicantRole,
          contactEmail: contactEmail.trim(),
          contactPhone: contactPhone.trim(),
          nationalIdNumber: nationalIdNumber.trim(),
          firstBranchName: firstBranchName.trim(),
          city: locationValue.city.trim(),
          streetAddress: locationValue.streetAddress.trim(),
          password: ownerPassword,
          language,
          acceptedTerms: true,
          acceptedPrivacy: true,
          declarationAccepted: true,
          website: honeypotWebsite,
        };
        if (locationValue.latitude !== null && locationValue.longitude !== null) {
          payload.latitude = locationValue.latitude;
          payload.longitude = locationValue.longitude;
          if (locationValue.accuracy !== null) {
            payload.locationAccuracyM = locationValue.accuracy;
          }
          if (locationValue.source) {
            payload.locationSource = locationValue.source;
          }
          if (locationValue.timestamp) {
            payload.locationCapturedAt = locationValue.timestamp;
          }
        }

        res = await fetch('/api/supermarket/apply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      }

      const data = await res.json();
      setIsSubmitting(false);
      if (res.ok) {
        onSuccess(
          data.message ||
            'Application submitted. The Smart Cart team will review your application. Once approved, you will be able to sign in.'
        );
      } else {
        setErrorMsg(data.error || 'Failed to submit application.');
      }
    } catch (err: any) {
      setIsSubmitting(false);
      setErrorMsg(err?.message || 'Network error.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-3.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-900 dark:text-indigo-200">
        <div className="flex items-center justify-between gap-2 font-bold mb-1">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Register a Supermarket Chain</span>
          </div>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-900/70">
            {t.applyStepCounter.replace('{step}', String(step))}
          </span>
        </div>
        <div className="w-full h-1.5 rounded-full bg-indigo-200 dark:bg-indigo-900 overflow-hidden mt-2">
          <div
            className="h-full bg-indigo-600 dark:bg-indigo-400 transition-all motion-reduce:transition-none"
            style={{ width: `${(step / 5) * 100}%` }}
          />
        </div>
        <div className="grid grid-cols-5 gap-1 mt-2.5">
          {stepsMeta.map((s) => {
            const Icon = s.icon;
            const active = step === s.id;
            const completed = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  if (s.id < step) {
                    setErrorMsg(null);
                    setStep(s.id);
                  }
                }}
                disabled={s.id > step}
                className={`p-1.5 rounded-lg text-[10px] font-bold flex flex-col items-center gap-0.5 transition motion-reduce:transition-none ${
                  active
                    ? 'bg-indigo-600 text-white'
                    : completed
                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                      : 'text-slate-400 dark:text-slate-500 cursor-default'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="truncate max-w-full">{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        {/* STEP 1: BUSINESS DETAILS */}
        {step === 1 && (
          <div className="space-y-3">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {t.registeredBusinessNameLabel} *
              </label>
              <input
                type="text"
                value={registeredBusinessName}
                onChange={(e) => setRegisteredBusinessName(e.target.value)}
                placeholder="e.g. Metro Retail Holdings Ltd"
                required
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {t.registeredBusinessNameHelp}
              </p>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {t.tradingNameLabel} *
              </label>
              <input
                type="text"
                value={chainName}
                onChange={(e) => setChainName(e.target.value)}
                placeholder="e.g. Metro Supermarkets"
                required
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {t.tradingNameHelp}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t.businessTypeLabel} *
                </label>
                <select
                  value={businessType}
                  onChange={(e) => setBusinessType(e.target.value as BusinessType)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                >
                  <option value="sole_proprietor">{t.businessTypeSoleProprietor}</option>
                  <option value="partnership">{t.businessTypePartnership}</option>
                  <option value="limited_company">{t.businessTypeLimitedCompany}</option>
                  <option value="other">{t.businessTypeOther}</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t.registrationNumberLabel} *
                </label>
                <input
                  type="text"
                  value={registrationNumber}
                  onChange={(e) => setRegistrationNumber(e.target.value.toUpperCase())}
                  placeholder="PVT-2023-12345"
                  required
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {t.registrationNumberHelp}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t.kraPinLabel} *
                </label>
                <input
                  type="text"
                  value={kraPin}
                  onChange={(e) => setKraPin(e.target.value.toUpperCase())}
                  placeholder="P051234567X"
                  maxLength={11}
                  required
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {t.kraPinHelp}
                </p>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t.permitNumberLabel} *
                </label>
                <input
                  type="text"
                  value={permitNumber}
                  onChange={(e) => setPermitNumber(e.target.value.toUpperCase())}
                  placeholder="SBP-NRB-2025-10293"
                  required
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {t.permitNumberHelp}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t.yearStartedLabel} *
                </label>
                <input
                  type="number"
                  value={yearStarted}
                  onChange={(e) => setYearStarted(e.target.value)}
                  min={1900}
                  max={new Date().getFullYear()}
                  required
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {t.yearStartedHelp}
                </p>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t.branchCountLabel} *
                </label>
                <input
                  type="number"
                  value={branchCount}
                  onChange={(e) => setBranchCount(e.target.value)}
                  min={1}
                  required
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {t.branchCountHelp}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Initial Products (Opt.)
                </label>
                <input
                  type="number"
                  value={initialProductCount}
                  onChange={(e) => setInitialProductCount(e.target.value)}
                  placeholder="e.g. 500"
                  min={0}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {t.headOfficeAddressLabel} *
              </label>
              <input
                type="text"
                value={headOfficeAddress}
                onChange={(e) => setHeadOfficeAddress(e.target.value)}
                placeholder="e.g. Valley Plaza, 2nd Floor, Mombasa Road, Nairobi"
                required
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {t.headOfficeAddressHelp}
              </p>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Additional Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="POS details or branch rollout notes..."
                className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
              />
            </div>
          </div>
        )}

        {/* STEP 2: OWNER / AUTHORISED PERSON */}
        {step === 2 && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t.fullName} *
                </label>
                <input
                  type="text"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="e.g. John Kamau"
                  required
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {t.ownerFullNameHelp}
                </p>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t.applicantRoleLabel} *
                </label>
                <select
                  value={applicantRole}
                  onChange={(e) => setApplicantRole(e.target.value as ApplicantRole)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                >
                  <option value="owner">{t.roleValueOwner}</option>
                  <option value="director">{t.roleValueDirector}</option>
                  <option value="manager">{t.roleValueManager}</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t.officialEmailLabel} *
                </label>
                <input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="owner@store.co.ke"
                  required
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {t.officialEmailHelp}
                </p>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t.officialPhoneLabel} *
                </label>
                <input
                  type="tel"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="+254712345678"
                  required
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {t.officialPhoneHelp}
                </p>
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {t.nationalIdNumberLabel} *
              </label>
              <input
                type="text"
                value={nationalIdNumber}
                onChange={(e) => setNationalIdNumber(e.target.value)}
                placeholder="e.g. 28491032 or AK123456"
                required
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white"
              />
              <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300 mt-1">
                {t.nationalIdNumberHelp}
              </p>
            </div>
          </div>
        )}

        {/* STEP 3: BRANCH LOCATION */}
        {step === 3 && (
          <div className="space-y-3">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                First Branch Name (Optional)
              </label>
              <input
                type="text"
                value={firstBranchName}
                onChange={(e) => setFirstBranchName(e.target.value)}
                placeholder="e.g. Central Branch"
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <BranchLocationPicker
              value={locationValue}
              onChange={setLocationValue}
              requireCity
              cityLabel={t.cityRegionFirstBranchLabel}
            />
          </div>
        )}

        {/* STEP 4: OPTIONAL DOCUMENTS */}
        {step === 4 && (
          <div className="space-y-3">
            <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-1">
              <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold uppercase tracking-wider">
                {t.documentsFasterApprovalBadge}
              </span>
              <p className="text-xs text-emerald-900 dark:text-emerald-200 leading-relaxed">
                {t.documentsStepSubtitle}
              </p>
            </div>

            {(
              [
                { key: 'business_registration', label: t.docBusinessRegLabel },
                { key: 'single_business_permit', label: t.docPermitLabel },
                { key: 'kra_pin_certificate', label: t.docKraCertLabel },
              ] as Array<{ key: ApplicationDocType; label: string }>
            ).map((item) => {
              const selectedFile = docs[item.key];
              return (
                <div
                  key={item.key}
                  className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      {item.label}
                    </span>
                    {selectedFile && (
                      <button
                        type="button"
                        onClick={() => handleFileChange(item.key, null)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {t.docUploadRemoveBtn}
                      </button>
                    )}
                  </div>

                  {selectedFile ? (
                    <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span className="truncate">{selectedFile.name}</span>
                      <span className="text-[11px] text-slate-500 shrink-0">
                        ({Math.max(1, Math.round(selectedFile.size / 1024))} KB)
                      </span>
                    </div>
                  ) : (
                    <label className="min-h-11 px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2 cursor-pointer hover:border-indigo-500 transition">
                      <FileUp className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span>{t.docUploadChooseFile}</span>
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                        onChange={(e) => handleFileChange(item.key, e.target.files?.[0] || null)}
                        className="sr-only"
                      />
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* STEP 5: ACCOUNT & DECLARATION */}
        {step === 5 && (
          <div className="space-y-3">
            {/* Hidden anti-bot honeypot field */}
            <div aria-hidden="true" className="hidden">
              <label>
                Website
                <input
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypotWebsite}
                  onChange={(e) => setHoneypotWebsite(e.target.value)}
                />
              </label>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Owner Password * (min 8 characters)
              </label>
              <input
                type="password"
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value)}
                placeholder="Create a secure owner password"
                required
                minLength={8}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
              />
              <div className="mt-1.5 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                  <span>{t.passwordStrengthLabel}:</span>
                  <span className="font-bold">{strengthLabel}</span>
                </div>
                <div className="grid grid-cols-4 gap-1 h-1.5">
                  {[1, 2, 3, 4].map((idx) => (
                    <div
                      key={idx}
                      className={`rounded-full ${
                        pwStrength.score >= idx
                          ? pwStrength.score >= 3
                            ? 'bg-emerald-500'
                            : pwStrength.score === 2
                              ? 'bg-amber-500'
                              : 'bg-rose-500'
                          : 'bg-slate-200 dark:bg-slate-700'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {t.confirmPassword} *
              </label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat password"
                required
                minLength={8}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={acceptedLegal}
                onChange={(e) => setAcceptedLegal(e.target.checked)}
                required
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 shrink-0"
              />
              <span className="leading-relaxed">
                {t.acceptLegalCheckboxBefore}{' '}
                <a
                  href="/terms"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onNavigateLegal('/terms');
                  }}
                  className="font-bold text-indigo-700 dark:text-indigo-400 underline"
                >
                  {t.termsOfUseLink}
                </a>{' '}
                {t.acceptLegalAndWord}{' '}
                <a
                  href="/privacy"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onNavigateLegal('/privacy');
                  }}
                  className="font-bold text-indigo-700 dark:text-indigo-400 underline"
                >
                  {t.privacyNoticeLink}
                </a>
                .
              </span>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer font-medium">
              <input
                type="checkbox"
                checked={declarationAccepted}
                onChange={(e) => setDeclarationAccepted(e.target.checked)}
                required
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 shrink-0"
              />
              <span className="leading-relaxed">{t.applicationDeclarationText}</span>
            </label>
          </div>
        )}

        {/* Step Navigation Buttons */}
        <div className="flex items-center gap-2 pt-2">
          {step > 1 && (
            <button
              type="button"
              onClick={handleBack}
              className="min-h-11 px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-700 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t.applyBackBtn}</span>
            </button>
          )}

          {step < 5 ? (
            <button
              type="button"
              onClick={handleNext}
              className="flex-1 min-h-11 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 shadow-sm transition"
            >
              <span>{t.applyNextBtn}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 min-h-11 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-2 shadow-md transition"
            >
              <span>{isSubmitting ? t.submitting : t.applySubmitBtn}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="text-center pt-1">
          <button
            type="button"
            onClick={onCancelToLogin}
            className="text-xs text-slate-500 hover:underline"
          >
            Already have an account? Back to Sign In
          </button>
        </div>
      </form>
    </div>
  );
};
