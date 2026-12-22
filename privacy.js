// Mask direct identifiers before sending text to an LLM or writing diagnostic logs.
export function maskPII(input=''){
 let s=String(input);
 s=s.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[EMAIL]');
 s=s.replace(/(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{9}(?!\d)/g,'[PHONE]');
 s=s.replace(/\b\d{12}\b/g,'[ID]');
 s=s.replace(/\b\d{6}\b/g,'[PINCODE]');
 return s;
}
