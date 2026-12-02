/**
 * EVID-DGC Legal Library
 * Offline reference for the Legal Professional role: statutes, case law and an
 * offence-to-section map for digital evidence matters in India.
 *
 * These are working summaries written for quick orientation. They are not the
 * bare text and not legal advice. Always confirm the exact wording against the
 * official bare act or the reported judgment before relying on it in a filing.
 */
(function () {
    'use strict';

    var ACTS = {
        BSA: { short: 'BSA 2023', name: 'Bharatiya Sakshya Adhiniyam, 2023', note: 'Replaced the Indian Evidence Act, 1872' },
        BNSS: { short: 'BNSS 2023', name: 'Bharatiya Nagarik Suraksha Sanhita, 2023', note: 'Replaced the Code of Criminal Procedure, 1973' },
        BNS: { short: 'BNS 2023', name: 'Bharatiya Nyaya Sanhita, 2023', note: 'Replaced the Indian Penal Code, 1860' },
        ITA: { short: 'IT Act 2000', name: 'Information Technology Act, 2000', note: 'Cyber offences, electronic records, intermediaries' },
        DPDP: { short: 'DPDP Act 2023', name: 'Digital Personal Data Protection Act, 2023', note: 'Personal data processing and breach duties' },
        IEA: { short: 'Evidence Act 1872', name: 'Indian Evidence Act, 1872 (repealed)', note: 'Still cited for matters begun before 1 July 2024 and in older judgments' }
    };

    var SECTIONS = [
        // ---- Bharatiya Sakshya Adhiniyam, 2023
        { act: 'BSA', sec: '2(1)(e)', title: 'Definition of document', summary: 'A document includes electronic and digital records. Emails, server logs, messages and files on devices are documents.', replaces: 'Evidence Act s.3 (document)', tags: ['electronic record', 'document', 'definition'] },
        { act: 'BSA', sec: '39', title: 'Opinions of experts', summary: 'The court may take the opinion of experts on points of science, art and similar fields. A forensic analyst report is expert opinion that the court weighs with the reasons behind it.', replaces: 'Evidence Act s.45', tags: ['expert', 'forensic', 'opinion', 'analyst'] },
        { act: 'BSA', sec: '57', title: 'Primary evidence', summary: 'Primary evidence is the document itself. For electronic records the explanations treat the original record, and copies made by the same process, as primary evidence.', replaces: 'Evidence Act s.62', tags: ['primary evidence', 'original', 'electronic record'] },
        { act: 'BSA', sec: '58', title: 'Secondary evidence', summary: 'Copies and other secondary material may be led in the cases the Act allows, for example when the original cannot be produced.', replaces: 'Evidence Act s.63', tags: ['secondary evidence', 'copy'] },
        { act: 'BSA', sec: '61', title: 'Electronic or digital record not to be denied admissibility', summary: 'An electronic or digital record has the same legal effect, validity and enforceability as a paper document and cannot be refused admission only because it is electronic.', replaces: 'Evidence Act s.65A (in part)', tags: ['admissibility', 'electronic record', 'digital'] },
        { act: 'BSA', sec: '62', title: 'Special provisions for contents of electronic records', summary: 'The contents of an electronic record are proved in line with section 63. Oral admissions about the contents are not enough.', replaces: 'Evidence Act s.65A', tags: ['proof', 'electronic record', 'contents'] },
        { act: 'BSA', sec: '63', title: 'Admissibility of electronic records (certificate)', summary: 'A computer output is admissible as a document if the conditions in the section are met and a certificate in the prescribed Schedule form is filed. The certificate is signed by the person in charge of the device and by an expert, and states the hash value of the record with the algorithm used (for example SHA-256).', replaces: 'Evidence Act s.65B', tags: ['certificate', 'hash', 'admissibility', 'electronic record', 'schedule', '65B'] },

        // ---- Evidence Act 1872 (kept for older matters)
        { act: 'IEA', sec: '65A', title: 'Special provisions as to evidence relating to electronic record', summary: 'Contents of electronic records may be proved only in accordance with section 65B.', replaces: 'Now BSA s.62', tags: ['electronic record', 'proof'] },
        { act: 'IEA', sec: '65B', title: 'Admissibility of electronic records', summary: 'Computer output is admissible on satisfying the conditions of the section and producing a certificate by a responsible official. Pre-July 2024 trials and appeals still turn on this section.', replaces: 'Now BSA s.63', tags: ['certificate', 'admissibility', '65B', 'electronic record'] },
        { act: 'IEA', sec: '45A', title: 'Opinion of Examiner of Electronic Evidence', summary: 'Opinion of the Examiner of Electronic Evidence notified under section 79A of the IT Act is a relevant fact.', replaces: 'See BSA s.39 for the current provision', tags: ['expert', 'examiner', 'electronic evidence'] },

        // ---- BNSS 2023
        { act: 'BNSS', sec: '94', title: 'Summons to produce document or thing', summary: 'A court or police officer may require production of a document or other thing, including electronic devices and communications, needed for an investigation or trial.', replaces: 'CrPC s.91', tags: ['production', 'summons', 'documents', 'device'] },
        { act: 'BNSS', sec: '105', title: 'Audio-video recording of search and seizure', summary: 'The process of search and of preparing the seizure list must be recorded by audio-video means, preferably on a mobile phone, and the recording sent to the Magistrate promptly.', replaces: 'New provision (no CrPC equivalent)', tags: ['search', 'seizure', 'recording', 'video', 'collection'] },
        { act: 'BNSS', sec: '106', title: 'Power of police officer to seize certain property', summary: 'A police officer may seize property alleged to be stolen or found in circumstances creating suspicion of an offence. Report the seizure to the Magistrate.', replaces: 'CrPC s.102', tags: ['seizure', 'property', 'collection'] },
        { act: 'BNSS', sec: '173', title: 'Information in cognizable cases (FIR, e-FIR)', summary: 'Information about a cognizable offence may be given orally, in writing or electronically. Electronic information is to be signed within three days. Zero FIR is recognised.', replaces: 'CrPC s.154', tags: ['fir', 'e-fir', 'complaint'] },
        { act: 'BNSS', sec: '176(3)', title: 'Forensic visit for serious offences', summary: 'For offences punishable with seven years or more, a forensic expert must visit the crime scene to collect forensic evidence, and the process is recorded on video.', replaces: 'New provision', tags: ['forensic', 'crime scene', 'collection'] },
        { act: 'BNSS', sec: '185', title: 'Search by police officer', summary: 'Search of a place by an investigating officer without a warrant in the situations the section allows, with reasons recorded and a copy sent to the Magistrate.', replaces: 'CrPC s.165', tags: ['search', 'warrant'] },
        { act: 'BNSS', sec: '193', title: 'Report of police officer on completion of investigation', summary: 'The final report, with the documents and statements relied on, is sent to the Magistrate. Electronic communication of the report is allowed.', replaces: 'CrPC s.173', tags: ['charge sheet', 'final report', 'investigation'] },
        { act: 'BNSS', sec: '230', title: 'Supply of copies of documents to the accused', summary: 'The accused must be given copies of the police report and documents relied on, which can include electronic copies. Plan disclosure of forensic reports and hash manifests here.', replaces: 'CrPC s.207', tags: ['disclosure', 'accused', 'documents'] },
        { act: 'BNSS', sec: '530', title: 'Trial and proceedings in electronic mode', summary: 'Proceedings, including recording of evidence and examination of witnesses, may be held in electronic mode.', replaces: 'New provision', tags: ['electronic mode', 'video conference', 'trial'] },

        // ---- IT Act 2000
        { act: 'ITA', sec: '4', title: 'Legal recognition of electronic records', summary: 'Where law requires information in writing, an electronic record that is accessible for later reference satisfies that requirement.', replaces: '', tags: ['electronic record', 'recognition'] },
        { act: 'ITA', sec: '43', title: 'Penalty and compensation for damage to computer systems', summary: 'Civil liability for unauthorised access, downloading, introducing malware, disruption, denial of access and similar acts. Compensation is claimed before the adjudicating officer.', replaces: '', tags: ['hacking', 'unauthorised access', 'malware', 'compensation', 'data theft'] },
        { act: 'ITA', sec: '65', title: 'Tampering with computer source documents', summary: 'Knowingly concealing, destroying or altering computer source code that must be kept by law is an offence.', replaces: '', tags: ['tampering', 'source code', 'alteration'] },
        { act: 'ITA', sec: '66', title: 'Computer related offences', summary: 'If a section 43 act is done dishonestly or fraudulently it is a criminal offence under this section.', replaces: '', tags: ['hacking', 'unauthorised access', 'fraud', 'cyber crime'] },
        { act: 'ITA', sec: '66C', title: 'Identity theft', summary: 'Fraudulent or dishonest use of another person\'s electronic signature, password or other unique identification feature.', replaces: '', tags: ['identity theft', 'password', 'impersonation'] },
        { act: 'ITA', sec: '66D', title: 'Cheating by personation using a computer resource', summary: 'Cheating by personation using a communication device or computer resource, such as phishing and fake profiles.', replaces: '', tags: ['phishing', 'impersonation', 'cheating', 'online fraud'] },
        { act: 'ITA', sec: '66E', title: 'Violation of privacy', summary: 'Capturing, publishing or transmitting images of a private area of a person without consent.', replaces: '', tags: ['privacy', 'images'] },
        { act: 'ITA', sec: '66F', title: 'Cyber terrorism', summary: 'Acts that deny authorised access to computer resources, or gain unauthorised access, with intent to threaten the unity, integrity, security or sovereignty of India.', replaces: '', tags: ['cyber terrorism', 'critical infrastructure'] },
        { act: 'ITA', sec: '67', title: 'Publishing obscene material in electronic form', summary: 'Publishing or transmitting obscene material electronically. Sections 67A and 67B deal with sexually explicit acts and child sexual abuse material.', replaces: '', tags: ['obscene', 'content'] },
        { act: 'ITA', sec: '69', title: 'Power to intercept, monitor or decrypt', summary: 'The government may direct interception, monitoring or decryption of information in the interest of sovereignty, security, public order or investigation of offences, under written reasoned orders and the safeguard rules.', replaces: '', tags: ['interception', 'decryption', 'surveillance', 'lawful access'] },
        { act: 'ITA', sec: '72', title: 'Breach of confidentiality and privacy', summary: 'Disclosure of electronic records, information or documents obtained under the Act\'s powers without the consent of the person concerned.', replaces: '', tags: ['confidentiality', 'disclosure'] },
        { act: 'ITA', sec: '79A', title: 'Central Government to notify Examiner of Electronic Evidence', summary: 'The Central Government may notify an agency as an Examiner of Electronic Evidence whose opinion on electronic form evidence is relevant before a court.', replaces: '', tags: ['examiner', 'expert', 'electronic evidence'] },

        // ---- BNS 2023
        { act: 'BNS', sec: '61', title: 'Criminal conspiracy', summary: 'An agreement between two or more persons to commit an offence, or a legal act by illegal means. Used where logs show coordinated action.', replaces: 'IPC s.120A, 120B', tags: ['conspiracy', 'common intention'] },
        { act: 'BNS', sec: '3(5)', title: 'Acts done by several persons in furtherance of common intention', summary: 'Each person is liable as if the act were done by him alone where it was done in furtherance of a common intention.', replaces: 'IPC s.34', tags: ['common intention', 'joint liability'] },
        { act: 'BNS', sec: '303', title: 'Theft', summary: 'Dishonestly taking movable property out of possession without consent. Data theft is often charged with IT Act section 66 as well.', replaces: 'IPC s.378, 379', tags: ['theft', 'data theft'] },
        { act: 'BNS', sec: '308', title: 'Extortion', summary: 'Putting a person in fear of injury and dishonestly inducing delivery of property. Covers ransomware and threat based demands.', replaces: 'IPC s.383, 384', tags: ['extortion', 'ransomware', 'blackmail'] },
        { act: 'BNS', sec: '316', title: 'Criminal breach of trust', summary: 'Dishonest misappropriation or conversion of property entrusted to a person, including by insiders with system access.', replaces: 'IPC s.405, 406, 409', tags: ['breach of trust', 'insider'] },
        { act: 'BNS', sec: '318', title: 'Cheating', summary: 'Deceiving a person to dishonestly induce delivery of property or a valuable security. Online frauds are charged here together with IT Act s.66D.', replaces: 'IPC s.415, 417, 420', tags: ['cheating', 'fraud', 'online fraud'] },
        { act: 'BNS', sec: '319', title: 'Cheating by personation', summary: 'Cheating by pretending to be another person.', replaces: 'IPC s.416, 419', tags: ['personation', 'impersonation', 'fraud'] },
        { act: 'BNS', sec: '336', title: 'Forgery', summary: 'Making a false document or false electronic record with intent to cause damage or injury, to support a claim or title, or to commit fraud. Sub-sections raise the offence where it is for cheating or harming reputation.', replaces: 'IPC s.463 to 471 (in part)', tags: ['forgery', 'false document', 'electronic record'] },
        { act: 'BNS', sec: '340', title: 'Forged document or electronic record, using it as genuine', summary: 'Fraudulently or dishonestly using as genuine a document or electronic record known to be forged.', replaces: 'IPC s.470, 471', tags: ['forgery', 'false electronic record'] },
        { act: 'BNS', sec: '229', title: 'Punishment for false evidence', summary: 'Intentionally giving false evidence in a judicial proceeding, or fabricating false evidence.', replaces: 'IPC s.191 to 193', tags: ['false evidence', 'fabrication', 'perjury'] },
        { act: 'BNS', sec: '238', title: 'Causing disappearance of evidence', summary: 'Causing evidence of an offence to disappear, or giving false information, to screen the offender. Deleting logs or wiping a device to hide an offence fits here.', replaces: 'IPC s.201', tags: ['destruction of evidence', 'deletion', 'wiping', 'logs'] },
        { act: 'BNS', sec: '351', title: 'Criminal intimidation', summary: 'Threatening a person with injury to person, reputation or property to cause alarm. Online threats and messages are covered.', replaces: 'IPC s.503, 506', tags: ['threat', 'intimidation', 'online'] },
        { act: 'BNS', sec: '356', title: 'Defamation', summary: 'Making or publishing an imputation intending to harm a person\'s reputation. Includes publication by electronic means.', replaces: 'IPC s.499, 500', tags: ['defamation', 'online'] },
        { act: 'BNS', sec: '111', title: 'Organised crime', summary: 'Continuing unlawful activity by a syndicate, including cyber crimes, for gain. Charge only where the elements are plainly shown.', replaces: 'New provision', tags: ['organised crime', 'cyber crime', 'syndicate'] },

        // ---- DPDP Act 2023
        { act: 'DPDP', sec: '4', title: 'Grounds for processing personal data', summary: 'Personal data may be processed only under a lawful purpose, with consent or for a listed legitimate use.', replaces: '', tags: ['consent', 'lawful purpose', 'personal data'] },
        { act: 'DPDP', sec: '5', title: 'Notice', summary: 'The data fiduciary gives a notice to the data principal about the personal data and purpose before or when seeking consent.', replaces: '', tags: ['notice', 'consent'] },
        { act: 'DPDP', sec: '7', title: 'Certain legitimate uses', summary: 'Processing without consent is allowed for listed uses, such as compliance with a court order or judgment and responding to a medical emergency.', replaces: '', tags: ['legitimate use', 'court order'] },
        { act: 'DPDP', sec: '8', title: 'General obligations of data fiduciary', summary: 'Reasonable security safeguards, accuracy, erasure when purpose ends and notice of a personal data breach to the Board and the affected person.', replaces: '', tags: ['breach', 'security safeguards', 'erasure', 'retention'] },
        { act: 'DPDP', sec: '17', title: 'Exemptions', summary: 'Certain duties do not apply, for example where processing is needed to prevent, detect, investigate or prosecute an offence, or to enforce a legal right or claim.', replaces: '', tags: ['exemption', 'investigation', 'law enforcement'] },
        { act: 'DPDP', sec: '33', title: 'Penalties', summary: 'The Data Protection Board may impose monetary penalties after inquiry. The Schedule sets amounts, with the highest tier for failure to take reasonable security safeguards.', replaces: '', tags: ['penalty', 'breach', 'schedule'] }
    ];

    var CASES = [
        { name: 'Anvar P.V. v. P.K. Basheer', cite: '(2014) 10 SCC 473', court: 'Supreme Court of India', year: 2014, point: 'Electronic records as secondary evidence are admissible only with the section 65B certificate. Oral evidence cannot replace it.', use: 'Why the section 63 BSA certificate must accompany every electronic exhibit.', tags: ['65B', 'certificate', 'electronic record', 'admissibility', 'secondary evidence'] },
        { name: 'Arjun Panditrao Khotkar v. Kailash Kushanrao Gorantyal', cite: '(2020) 7 SCC 1', court: 'Supreme Court of India (3 judges)', year: 2020, point: 'The certificate is a condition for admissibility of secondary electronic evidence. Shafhi Mohammad was overruled. A party who cannot get the certificate may seek the court\'s help to compel its production.', use: 'Timing and compulsion of the certificate; what to do when the device owner will not sign.', tags: ['65B', 'certificate', 'admissibility', 'electronic record', 'compel production'] },
        { name: 'Shafhi Mohammad v. State of Himachal Pradesh', cite: '(2018) 2 SCC 801', court: 'Supreme Court of India', year: 2018, point: 'Held the certificate need not be produced by a party who is not in control of the device. This view was overruled in Arjun Panditrao Khotkar (2020).', use: 'Cite only as overruled authority. Do not rely on it.', tags: ['65B', 'overruled', 'certificate'] },
        { name: 'State (NCT of Delhi) v. Navjot Sandhu (Parliament attack case)', cite: '(2005) 11 SCC 600', court: 'Supreme Court of India', year: 2005, point: 'Printouts of call records were admitted on other proof of their reliability, a view later narrowed by Anvar.', use: 'Historical background on call detail records. Confirm current status before citing.', tags: ['call records', 'cdr', 'electronic record'] },
        { name: 'Tomaso Bruno v. State of Uttar Pradesh', cite: '(2015) 7 SCC 178', court: 'Supreme Court of India', year: 2015, point: 'CCTV footage is the best evidence when its recording is available. Failure to produce relevant footage can lead to an adverse inference against the prosecution.', use: 'Disclosure and preservation duty for video evidence.', tags: ['cctv', 'video', 'adverse inference', 'preservation'] },
        { name: 'R.M. Malkani v. State of Maharashtra', cite: '(1973) 1 SCC 471', court: 'Supreme Court of India', year: 1973, point: 'A tape recorded conversation is admissible if it is relevant, the voice is identified and the recording is shown not to be tampered with.', use: 'Authenticity tests for audio evidence.', tags: ['audio', 'tape', 'authenticity', 'tampering'] },
        { name: 'Pooran Mal v. Director of Inspection (Investigation)', cite: '(1974) 1 SCC 345', court: 'Supreme Court of India', year: 1974, point: 'Relevant evidence is not excluded only because of how it was obtained, unless a statute or constitutional protection bars it. The court may still weigh the irregularity.', use: 'Illegally or irregularly obtained evidence argument.', tags: ['illegally obtained', 'admissibility', 'search'] },
        { name: 'Justice K.S. Puttaswamy (Retd.) v. Union of India', cite: '(2017) 10 SCC 1', court: 'Supreme Court of India (9 judges)', year: 2017, point: 'Privacy is a fundamental right under Article 21. Any intrusion needs legality, a legitimate aim and proportionality.', use: 'Proportionality of device searches, interception and data requests.', tags: ['privacy', 'proportionality', 'article 21', 'surveillance'] },
        { name: 'Shreya Singhal v. Union of India', cite: '(2015) 5 SCC 1', court: 'Supreme Court of India', year: 2015, point: 'Section 66A of the IT Act struck down. Section 79 and the blocking rules read down for intermediaries.', use: 'Never charge under s.66A. Intermediary takedown only on court or government order.', tags: ['66A', 'intermediary', 'free speech', 'takedown'] },
        { name: 'Selvi v. State of Karnataka', cite: '(2010) 7 SCC 263', court: 'Supreme Court of India (3 judges)', year: 2010, point: 'Compulsory narco-analysis, polygraph and brain mapping violate the protection against self-incrimination and personal liberty.', use: 'Limits on compelled testimonial material, including forced disclosure of passwords and biometrics.', tags: ['self-incrimination', 'article 20(3)', 'compulsion', 'password'] },
        { name: 'State of Bombay v. Kathi Kalu Oghad', cite: 'AIR 1961 SC 1808', court: 'Supreme Court of India (11 judges)', year: 1961, point: 'Giving specimen handwriting, signatures and fingerprints is not testimonial compulsion under Article 20(3).', use: 'Basis for compelling physical samples and exemplars as against testimony.', tags: ['self-incrimination', 'fingerprints', 'samples', 'article 20(3)'] },
        { name: 'Sonu @ Amar v. State of Haryana', cite: '(2017) 8 SCC 570', court: 'Supreme Court of India', year: 2017, point: 'An objection to the lack of a section 65B certificate must be raised when the document is tendered. It cannot be raised for the first time on appeal if it was not taken at trial.', use: 'Raise or meet the certificate objection at the right stage.', tags: ['65B', 'objection', 'cdr', 'timing'] }
    ];

    var OFFENCES = [
        { key: 'hacking', label: 'Hacking or unauthorised access', icon: 'terminal', desc: 'Entering or using a computer or network without permission.', refs: ['ITA:43', 'ITA:66', 'ITA:65', 'BNS:61'] },
        { key: 'identity', label: 'Identity theft and impersonation', icon: 'user-x', desc: 'Using another person\'s credentials or posing as someone else.', refs: ['ITA:66C', 'ITA:66D', 'BNS:319', 'BNS:318'] },
        { key: 'fraud', label: 'Online fraud and phishing', icon: 'credit-card', desc: 'Deceiving a victim over email, messages or fake sites to obtain money or data.', refs: ['ITA:66D', 'BNS:318', 'BNS:319', 'BNS:61'] },
        { key: 'ransom', label: 'Ransomware and extortion', icon: 'lock', desc: 'Locking systems or threatening exposure for payment.', refs: ['BNS:308', 'ITA:43', 'ITA:66', 'BNS:351'] },
        { key: 'datatheft', label: 'Data theft and insider misuse', icon: 'database', desc: 'Copying or taking confidential data, including by an employee.', refs: ['ITA:43', 'ITA:66', 'BNS:303', 'BNS:316', 'ITA:72'] },
        { key: 'tamper', label: 'Evidence tampering or deletion', icon: 'eraser', desc: 'Altering, wiping or hiding logs, files or devices to cover an offence.', refs: ['BNS:238', 'ITA:65', 'BNS:229', 'BNS:336'] },
        { key: 'forged', label: 'Forged electronic records', icon: 'file-warning', desc: 'False emails, documents or digital signatures made or used as genuine.', refs: ['BNS:336', 'BNS:340', 'ITA:66', 'ITA:66C'] },
        { key: 'privacy', label: 'Privacy violation and data breach', icon: 'eye-off', desc: 'Capturing or sharing private content, or failing to protect personal data.', refs: ['ITA:66E', 'ITA:72', 'DPDP:8', 'DPDP:33'] },
        { key: 'threat', label: 'Online threats and defamation', icon: 'message-square-warning', desc: 'Threatening or defamatory messages and posts.', refs: ['BNS:351', 'BNS:356', 'ITA:67'] },
        { key: 'terror', label: 'Cyber terrorism and critical systems', icon: 'zap', desc: 'Attacks on critical information infrastructure to threaten national security.', refs: ['ITA:66F', 'ITA:69', 'BNS:111', 'BNS:61'] }
    ];

    var ADMISSIBILITY = [
        { key: 'authentic', label: 'Authenticity: record is what it claims to be', hint: 'Hash computed at seizure matches the hash now. No unexplained edits.', ref: 'BSA 63, 57' },
        { key: 'certificate', label: 'Section 63 BSA certificate prepared (Part A and Part B)', hint: 'Signed by the person in charge of the device and by an expert, with the hash value and algorithm.', ref: 'BSA 63' },
        { key: 'chain', label: 'Chain of custody unbroken', hint: 'Every handover is recorded and accepted. The hash-chained custody log verifies.', ref: 'BNSS 105, 106' },
        { key: 'lawful', label: 'Lawfully collected', hint: 'Warrant, consent or statutory power. Search and seizure recorded on video where required.', ref: 'BNSS 94, 105, 185' },
        { key: 'privacy', label: 'Privacy and data protection reviewed', hint: 'Intrusion is lawful, necessary and proportionate. Personal data is handled under DPDP exemptions or consent.', ref: 'DPDP 7, 17; Puttaswamy' },
        { key: 'expert', label: 'Expert report supports the findings', hint: 'The analyst report states method, tools, findings and limits, and is signed.', ref: 'BSA 39; IT Act 79A' },
        { key: 'relevance', label: 'Relevance to facts in issue', hint: 'The item proves or disproves a fact the charge or claim depends on.', ref: 'BSA' },
        { key: 'disclosure', label: 'Ready for disclosure to the other side', hint: 'Copies, hash manifest and reports can be supplied with the report or documents relied on.', ref: 'BNSS 230' }
    ];

    var GLOSSARY = [
        { term: 'Hash value', def: 'A fixed length fingerprint of a file computed by an algorithm such as SHA-256. Any change to the file changes the hash.' },
        { term: 'Chain of custody', def: 'The recorded history of who held an exhibit, when, and why. A gap invites an argument that the item was altered.' },
        { term: 'Primary evidence', def: 'The original document or record itself. For electronic records, see BSA section 57.' },
        { term: 'Secondary evidence', def: 'Copies or descriptions of an original. Electronic outputs are proved through the section 63 certificate.' },
        { term: 'Admissibility', def: 'Whether the court may receive the item at all. Weight, which is how much the court trusts it, is a separate question.' },
        { term: 'Legal hold', def: 'A direction to preserve material and stop routine deletion because a case is expected or pending.' },
        { term: 'Examiner of Electronic Evidence', def: 'A government agency notified under IT Act section 79A whose opinion on electronic evidence is relevant before a court.' }
    ];

    function key(r) { return r.act + ':' + r.sec; }
    function bySec(k) { for (var i = 0; i < SECTIONS.length; i++) if (key(SECTIONS[i]) === k) return SECTIONS[i]; return null; }

    function norm(s) { return String(s == null ? '' : s).toLowerCase(); }
    function score(hay, terms) {
        var n = 0;
        for (var i = 0; i < terms.length; i++) { if (hay.indexOf(terms[i]) === -1) return 0; n++; }
        return n;
    }

    function searchSections(q, actFilter) {
        var terms = norm(q).split(/\s+/).filter(Boolean);
        return SECTIONS.filter(function (s) { return !actFilter || actFilter === 'ALL' || s.act === actFilter; })
            .map(function (s) {
                if (!terms.length) return { s: s, w: 1 };
                var head = norm(s.sec + ' ' + s.title + ' ' + ACTS[s.act].short + ' ' + s.tags.join(' '));
                var all = head + ' ' + norm(s.summary + ' ' + s.replaces);
                if (!score(all, terms)) return { s: s, w: 0 };
                var w = 1 + (score(head, terms) ? 3 : 0);
                if (norm(s.sec) === terms[0]) w += 5;
                return { s: s, w: w };
            }).filter(function (x) { return x.w > 0; })
            .sort(function (a, b) { return b.w - a.w; })
            .map(function (x) { return x.s; });
    }

    function searchCases(q) {
        var terms = norm(q).split(/\s+/).filter(Boolean);
        return CASES.filter(function (c) {
            if (!terms.length) return true;
            return score(norm(c.name + ' ' + c.cite + ' ' + c.point + ' ' + c.use + ' ' + c.court + ' ' + c.year + ' ' + c.tags.join(' ')), terms) > 0;
        });
    }

    function citation(s) { return 'Section ' + s.sec + ', ' + ACTS[s.act].name + (s.replaces ? ' (' + s.replaces + ')' : ''); }

    window.LegalLibrary = {
        ACTS: ACTS, SECTIONS: SECTIONS, CASES: CASES, OFFENCES: OFFENCES, ADMISSIBILITY: ADMISSIBILITY, GLOSSARY: GLOSSARY,
        key: key, bySec: bySec, searchSections: searchSections, searchCases: searchCases, citation: citation,
        DISCLAIMER: 'Reference and demo material only. This is not legal advice and not the text of the law. Summaries may be incomplete or out of date. Always read the official bare act or the reported judgment, and ask a qualified advocate, before relying on anything here or putting it in a filing.'
    };
})();
