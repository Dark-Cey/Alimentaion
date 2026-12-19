export const DEVELOPER_NAME = 'Lys Sarcey';
export const DEVELOPER_EMAIL = 'lyssarcey@gmail.com';

export function sanitizeWhatsAppDigits(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw.replace(/\D+/g, '').slice(0, 18);
}

export interface CountryDialCode {
  iso: string;
  country: string;
  dial: string;
}

export const COUNTRY_DIAL_CODES: CountryDialCode[] = [
  {iso: 'ZA', country: 'Afrique du Sud', dial: '+27'},
  {iso: 'DZ', country: 'Algérie', dial: '+213'},
  {iso: 'DE', country: 'Allemagne', dial: '+49'},
  {iso: 'AO', country: 'Angola', dial: '+244'},
  {iso: 'SA', country: 'Arabie saoudite', dial: '+966'},
  {iso: 'BE', country: 'Belgique', dial: '+32'},
  {iso: 'BJ', country: 'Bénin', dial: '+229'},
  {iso: 'BR', country: 'Brésil', dial: '+55'},
  {iso: 'BF', country: 'Burkina Faso', dial: '+226'},
  {iso: 'BI', country: 'Burundi', dial: '+257'},
  {iso: 'CM', country: 'Cameroun', dial: '+237'},
  {iso: 'CA', country: 'Canada / États-Unis', dial: '+1'},
  {iso: 'CV', country: 'Cap-Vert', dial: '+238'},
  {iso: 'CF', country: 'Centrafrique', dial: '+236'},
  {iso: 'CN', country: 'Chine', dial: '+86'},
  {iso: 'KM', country: 'Comores', dial: '+269'},
  {iso: 'CG', country: 'Congo-Brazzaville', dial: '+242'},
  {iso: 'CD', country: 'Congo (RDC)', dial: '+243'},
  {iso: 'CI', country: 'Côte d’Ivoire', dial: '+225'},
  {iso: 'DJ', country: 'Djibouti', dial: '+253'},
  {iso: 'EG', country: 'Égypte', dial: '+20'},
  {iso: 'AE', country: 'Émirats arabes unis', dial: '+971'},
  {iso: 'ES', country: 'Espagne', dial: '+34'},
  {iso: 'ET', country: 'Éthiopie', dial: '+251'},
  {iso: 'FR', country: 'France', dial: '+33'},
  {iso: 'GA', country: 'Gabon', dial: '+241'},
  {iso: 'GM', country: 'Gambie', dial: '+220'},
  {iso: 'GH', country: 'Ghana', dial: '+233'},
  {iso: 'GN', country: 'Guinée', dial: '+224'},
  {iso: 'GW', country: 'Guinée-Bissau', dial: '+245'},
  {iso: 'GQ', country: 'Guinée équatoriale', dial: '+240'},
  {iso: 'HT', country: 'Haïti', dial: '+509'},
  {iso: 'IN', country: 'Inde', dial: '+91'},
  {iso: 'IT', country: 'Italie', dial: '+39'},
  {iso: 'JP', country: 'Japon', dial: '+81'},
  {iso: 'KE', country: 'Kenya', dial: '+254'},
  {iso: 'LB', country: 'Liban', dial: '+961'},
  {iso: 'LR', country: 'Libéria', dial: '+231'},
  {iso: 'LU', country: 'Luxembourg', dial: '+352'},
  {iso: 'MG', country: 'Madagascar', dial: '+261'},
  {iso: 'ML', country: 'Mali', dial: '+223'},
  {iso: 'MA', country: 'Maroc', dial: '+212'},
  {iso: 'MU', country: 'Maurice', dial: '+230'},
  {iso: 'MR', country: 'Mauritanie', dial: '+222'},
  {iso: 'MZ', country: 'Mozambique', dial: '+258'},
  {iso: 'NE', country: 'Niger', dial: '+227'},
  {iso: 'NG', country: 'Nigeria', dial: '+234'},
  {iso: 'UG', country: 'Ouganda', dial: '+256'},
  {iso: 'NL', country: 'Pays-Bas', dial: '+31'},
  {iso: 'PT', country: 'Portugal', dial: '+351'},
  {iso: 'QA', country: 'Qatar', dial: '+974'},
  {iso: 'GB', country: 'Royaume-Uni', dial: '+44'},
  {iso: 'RU', country: 'Russie', dial: '+7'},
  {iso: 'RW', country: 'Rwanda', dial: '+250'},
  {iso: 'ST', country: 'São Tomé-et-Príncipe', dial: '+239'},
  {iso: 'SN', country: 'Sénégal', dial: '+221'},
  {iso: 'SL', country: 'Sierra Leone', dial: '+232'},
  {iso: 'SD', country: 'Soudan', dial: '+249'},
  {iso: 'CH', country: 'Suisse', dial: '+41'},
  {iso: 'TZ', country: 'Tanzanie', dial: '+255'},
  {iso: 'TD', country: 'Tchad', dial: '+235'},
  {iso: 'TG', country: 'Togo', dial: '+228'},
  {iso: 'TN', country: 'Tunisie', dial: '+216'},
  {iso: 'TR', country: 'Turquie', dial: '+90'},
  {iso: 'ZM', country: 'Zambie', dial: '+260'},
  {iso: 'ZW', country: 'Zimbabwe', dial: '+263'},
];

const SORTED_DIAL_CODES = [...COUNTRY_DIAL_CODES].sort(
  (a, b) => b.dial.length - a.dial.length
);

export function splitPhoneByDialCode(rawPhone?: string | null): {
  dialCode: string;
  localNumber: string;
} {
  const digits = sanitizeWhatsAppDigits(rawPhone);
  if (!digits) return {dialCode: '', localNumber: ''};

  const normalized = digits.startsWith('00') ? digits.slice(2) : digits;
  for (const entry of SORTED_DIAL_CODES) {
    const codeDigits = entry.dial.slice(1);
    if (normalized.startsWith(codeDigits)) {
      return {
        dialCode: entry.dial,
        localNumber: normalized.slice(codeDigits.length),
      };
    }
  }
  return {dialCode: '', localNumber: normalized};
}

export function buildWhatsAppUrl(rawPhone?: string | null, sessionLabel?: string): string | null {
  const digits = sanitizeWhatsAppDigits(rawPhone);
  if (digits.length < 7) return null;
  const text = sessionLabel
    ? `Bonjour ${DEVELOPER_NAME}, je vous contacte au sujet de ma session « ${sessionLabel} » sur Alimentation.`
    : `Bonjour ${DEVELOPER_NAME}, je vous contacte au sujet de l’application Alimentation.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function buildEmailUrl(sessionLabel?: string): string {
  const subject = sessionLabel
    ? `Alimentation — Session ${sessionLabel}`
    : 'Alimentation — Contact';
  const body = sessionLabel
    ? `Bonjour ${DEVELOPER_NAME},\n\nJe vous contacte au sujet de ma session « ${sessionLabel} » sur Alimentation.\n`
    : `Bonjour ${DEVELOPER_NAME},\n\n`;
  return `mailto:${DEVELOPER_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
