import type { NaacFormulaId } from "@edulink/contracts";

/**
 * PART B OF THE YEARLY REPORT (AQAR) AS NAAC'S OWN FORM ASKS IT (24 December 2026). Its numbers are the form's, not those
 * of the lists a cycle is scored on (contracts naac.ts), which were cut down in 2022. Read in:
 *   - "AQAR format for Affiliated/Constituent (PG) Colleges", with effect from 2020-21 (guidelines for the IQAC, pp. 20-60);
 *   - "AQAR Format for Autonomous Colleges", updated April 2022.
 * The form for affiliated undergraduate colleges was not read as a document: by the reports that such colleges have
 * filed it differs from the postgraduate one in criterion 3 alone, which has no research guides, no Ph.D. registrations
 * and no question on innovation.
 */
export type AqarFormCode = "AFFILIATED_UG" | "AFFILIATED_PG" | "AUTONOMOUS";
/** A number the report counts by itself, for no formula of the metric lists asks for it. */
export type AqarCount = "fundedDepartments" | "teachersWithProjects" | "helpedByGovernment" | "helpedByOthers" | "higherStudies";
export type AqarRow = {
  code: string;
  kind: "QnM" | "QlM";
  text: string;
  /** The share, ratio or number the records give. */
  formula?: NaacFormulaId;
  /** The question asks for an amount: this fact is the answer, and the formula's share stands beside it. */
  amount?: "infraLakhs" | "maintenanceLakhs";
  /** What the row asks for where it is a plain number. */
  count?: AqarCount;
  /** A number printed before the formula's own. */
  first?: AqarCount;
  /** The described metrics of the older list whose text answers this question while the year has no answer of its own. */
  written?: readonly string[];
};

const QL = (code: string, text: string, ...written: string[]): AqarRow => ({ code, kind: "QlM", text, ...(written.length ? { written } : {}) });
const QN = (code: string, formula: NaacFormulaId, text: string, first?: AqarCount): AqarRow => ({ code, kind: "QnM", text, formula, ...(first ? { first } : {}) });
const N = (code: string, count: AqarCount, text: string): AqarRow => ({ code, kind: "QnM", text, count });
const LAKHS = (code: string, amount: NonNullable<AqarRow["amount"]>, formula: NaacFormulaId, text: string): AqarRow => ({ code, kind: "QnM", text, formula, amount });
/** Whether the row's formula gives a share of a hundred, which is never printed without its sign. */
export const isShare = (row: AqarRow): boolean => Boolean(row.formula?.endsWith("_PCT"));
/** A figure the platform does not hold: the college types it. */
const TYPED = (code: string, text: string): AqarRow => ({ code, kind: "QnM", text });

const C2_START = [
  QN("2.1.1", "ENROLMENT_PCT", "Enrolment: students admitted and sanctioned seats during the year"),
  QN("2.1.2", "RESERVED_SEATS_PCT", "Seats filled against those reserved for various categories during the year, without supernumerary seats"),
  QL("2.2.1", "The institution assesses the learning levels of the students and organises special programmes for advanced learners and slow learners", "2.2.1"),
  QN("2.2.2", "STUDENT_TEACHER_RATIO", "Student - full time teacher ratio"),
  QL("2.3.1", "Student centric methods, such as experiential learning, participative learning and problem solving methodologies are used for enhancing learning experiences", "2.3.1"),
  QL("2.3.2", "Teachers use ICT enabled tools for effective teaching-learning process", "2.3.2"),
  QN("2.3.3", "MENTOR_RATIO", "Ratio of students to mentor for academic and other related issues"),
];
const C2_TEACHERS = [
  QN("2.4.1", "FULLTIME_VS_SANCTIONED_PCT", "Full time teachers against sanctioned posts during the year"),
  QN("2.4.2", "PHD_NET_PCT", "Full time teachers with Ph.D. / D.M. / M.Ch. / D.N.B. Superspeciality / D.Sc. / D.Litt. during the year"),
  QN("2.4.3", "TEACHING_EXPERIENCE", "Teaching experience of full time teachers in the same institution: the total of years, and years to a teacher"),
];
const C2_END = [
  QL("2.6.1", "Programme and course outcomes for all programmes are stated and displayed on the website and communicated to teachers and students", "2.6.1"),
  QL("2.6.2", "Attainment of programme outcomes and course outcomes is evaluated by the institution", "2.6.2"),
  QN("2.6.3", "PASS_PCT", "Pass percentage of the final year students during the year"),
  QN("2.7.1", "SSS", "Student Satisfaction Survey (SSS) on overall institutional performance: the mean of the answers, 0 to 4"),
];
const FEEDBACK = [
  QN("1.4.1", "FEEDBACK_STAKEHOLDERS", "Feedback on the syllabus is obtained from students, teachers, employers and alumni: how many of the four"),
  QN("1.4.2", "FEEDBACK_PROCESS", "Feedback is collected, analysed, acted on, and put on the website: how many of the four steps"),
];
/** Awards, programmes and students of extension, then the collaborations: the same questions under each form's own numbers. */
const extension = (ki: string, next: string, written: string) => [
  QL(`${ki}.1`, "Extension activities in the neighbourhood community, sensitising students to social issues, and their impact during the year", written),
  QN(`${ki}.2`, "EXTENSION_AWARDS", "Awards and recognitions received for extension activities from government / government recognised bodies during the year"),
  QN(`${ki}.3`, "EXTENSION_PROGRAMMES", "Extension and outreach programmes conducted through NSS / NCC / government and government recognised bodies during the year"),
  QN(`${ki}.4`, "EXTENSION_STUDENT_PCT", `Students participating in the extension activities at ${ki}.3 during the year`),
  QN(`${next}.1`, "COLLABORATIONS", "Collaborative activities for research, faculty exchange, student exchange / internship during the year"),
  QN(`${next}.2`, "MOUS", "Functional MoUs with institutions, other universities, industries, corporate houses during the year"),
];
const GRANTS = "Grants received from government and non-governmental agencies for research projects / endowments during the year (INR in lakhs)";
const DEPARTMENTS = "Departments having research projects funded by government and non-government agencies during the year";
const WORKSHOPS = "Workshops / seminars on research methodology, Intellectual Property Rights (IPR) and entrepreneurship during the year";
const PAPERS = "Research papers per teacher in the journals notified on the UGC website during the year";
const BOOKS = "Books and chapters in edited volumes published and papers in conference proceedings, per teacher, during the year";
const GUIDES = "Teachers recognised as research guides";
const INNOVATION = "Institution has created an ecosystem for innovations and has initiatives for creation and transfer of knowledge";

const C4 = [
  QL("4.1.1", "The institution has adequate infrastructure and physical facilities for teaching-learning: classrooms, laboratories, computing equipment", "4.1.1"),
  QL("4.1.2", "The institution has adequate facilities for cultural activities, sports, games (indoor, outdoor), gymnasium, yoga centre", "4.1.1"),
  TYPED("4.1.3", "Classrooms and seminar halls with ICT-enabled facilities"),
  LAKHS("4.1.4", "infraLakhs", "INFRA_EXPENDITURE_PCT", "Expenditure, excluding salary, for infrastructure augmentation during the year (INR in lakhs)"),
  QL("4.2.1", "Library is automated using Integrated Library Management System (ILMS)", "4.2.1"),
  TYPED("4.2.2", "The institution has subscription for e-journals, e-ShodhSindhu, Shodhganga membership, e-books, databases, remote access to e-resources"),
  TYPED("4.2.3", "Expenditure for purchase of books / e-books and subscription to journals / e-journals during the year (INR in lakhs)"),
  TYPED("4.2.4", "Per day usage of library by teachers and students (footfalls and login data for online access) during the year"),
  QL("4.3.1", "Institution frequently updates its IT facilities including Wi-Fi", "4.3.1"),
  QN("4.3.2", "STUDENT_COMPUTER_RATIO", "Student - computer ratio"),
  QN("4.3.3", "BANDWIDTH", "Bandwidth of internet connection in the institution (Mbps)"),
];
const C4_END = [
  LAKHS("4.4.1", "maintenanceLakhs", "MAINTENANCE_EXPENDITURE_PCT", "Expenditure incurred on maintenance of infrastructure (physical and academic support facilities), excluding salary, during the year (INR in lakhs)"),
  QL("4.4.2", "There are established systems and procedures for maintaining and utilising physical, academic and support facilities", "4.4.2"),
];
const C5 = [
  QN("5.1.1", "SCHOLARSHIP_PCT", "Students benefited by scholarships and freeships provided by the Government during the year; the percentage is of the students helped by anybody", "helpedByGovernment"),
  N("5.1.2", "helpedByOthers", "Students benefited by scholarships, freeships etc. provided by the institution / non-government bodies during the year"),
  QN("5.1.3", "CAPACITY_BUILDING", "Capacity building and skills enhancement: soft skills, language and communication skills, life skills, ICT / computing skills: how many of the four"),
  QN("5.1.4", "CAREER_GUIDANCE_PCT", "Students benefited by guidance for competitive examinations and career counselling during the year"),
  QN("5.1.5", "GRIEVANCE_MECHANISM", "Transparent mechanism for timely redressal of student grievances including sexual harassment and ragging cases: how many of the four steps"),
  QN("5.2.1", "PROGRESSION_PCT", "Placement of outgoing students during the year; the percentage is of those placed and those gone on to higher education together"),
  N("5.2.2", "higherStudies", "Students progressing to higher education during the year"),
  QN("5.2.3", "COMPETITIVE_EXAMS_PCT", "Students qualifying in state / national / international level examinations during the year"),
  QN("5.3.1", "STUDENT_AWARDS", "Awards / medals for outstanding performance in sports / cultural activities at university / state / national / international level during the year"),
  QL("5.3.2", "Students' representation and engagement in administrative, co-curricular and extracurricular activities (student council, various bodies)"),
  QN("5.3.3", "EVENTS_PER_YEAR", "Sports and cultural events / competitions during the year"),
  QL("5.4.1", "Alumni Association contributes significantly to the development of the institution through financial and / or other support services", "5.4.1"),
  TYPED("5.4.2", "Alumni contribution during the year (INR in lakhs)"),
];
const C6_START = [
  QL("6.1.1", "The governance of the institution is reflective of and in tune with the vision and mission of the institution", "6.1.1"),
  QL("6.1.2", "The effective leadership is visible in various institutional practices such as decentralisation and participative management", "6.1.1"),
  QL("6.2.1", "The institutional strategic / perspective plan is effectively deployed", "6.2.1"),
  QL("6.2.2", "The functioning of the institutional bodies is effective and efficient as visible from policies, administrative setup, appointment and service rules, procedures", "6.2.1"),
  QN("6.2.3", "EGOVERNANCE", "Implementation of e-governance in administration, finance and accounts, student admission and support, examination: how many of the four"),
  QL("6.3.1", "The institution has effective welfare measures for teaching and non-teaching staff", "6.3.1"),
  QN("6.3.2", "TEACHER_SUPPORT_PCT", "Teachers provided with financial support to attend conferences / workshops and towards membership fee of professional bodies during the year"),
  TYPED("6.3.3", "Professional development / administrative training programmes organised by the institution for teaching and non-teaching staff during the year"),
  QN("6.3.4", "TEACHERS_IN_FDP_PCT", "Teachers undergoing online / face-to-face Faculty Development Programmes (FDP) during the year"),
];
const C6_END = [
  QL("6.4.1", "Institution conducts internal and external financial audits regularly", "6.4.1"),
  TYPED("6.4.2", "Funds / grants received from non-government bodies, individuals, philanthropists during the year, not covered in criterion 3 (INR in lakhs)"),
  QL("6.4.3", "Institutional strategies for mobilisation of funds and the optimal utilisation of resources", "6.4.1"),
  QL("6.5.1", "Internal Quality Assurance Cell (IQAC) has contributed significantly for institutionalising the quality assurance strategies and processes", "6.5.1"),
  QL("6.5.2", "The institution reviews its teaching learning process, structures and methodologies of operations and learning outcomes at periodic intervals through the IQAC", "6.5.1"),
  QN("6.5.3", "QA_INITIATIVES", "Quality assurance initiatives: regular IQAC meetings and use of feedback, collaborative quality initiatives, participation in NIRF, any other quality audit: how many of the four"),
];
/** The green items (7.1.2 to 7.1.5 and 7.1.7) are read by their ticks, under these numbers in both forms (contracts YEARLY_GREEN_ITEMS). */
const C7 = [
  QL("7.1.1", "Measures initiated by the institution for the promotion of gender equity during the year", "7.1.1"),
  QN("7.1.6", "QUALITY_AUDITS", "Quality audits on environment and energy undertaken by the institution"),
  QL("7.1.8", "Institutional efforts / initiatives in providing an inclusive environment, tolerance and harmony towards cultural, regional, linguistic, communal, socio-economic and other diversities", "7.1.4"),
  QL("7.1.9", "Sensitisation of students and employees to the constitutional obligations: values, rights, duties and responsibilities of citizens", "7.1.4"),
  QL("7.2.1", "Two best practices successfully implemented by the institution as per NAAC format", "7.2.1"),
  QL("7.3.1", "The performance of the institution in one area distinctive to its priority and thrust", "7.3.1"),
];
const AFFILIATED_C1_C2 = [
  QL("1.1.1", "The institution ensures effective curriculum delivery through a well planned and documented process", "1.1.1"),
  QL("1.1.2", "The institution adheres to the academic calendar including for the conduct of Continuous Internal Evaluation (CIE)", "1.1.1"),
  TYPED("1.1.3", "Teachers participate in the academic council / BoS of the affiliating university, the setting of question papers, the design of add-on courses, the university's assessment: which, and how many teachers"),
  QN("1.2.1", "CBCS_PCT", "Programmes in which Choice Based Credit System (CBCS) / elective course system has been implemented"),
  QN("1.2.2", "VALUE_ADDED_COURSES", "Add on / certificate programmes offered during the year"),
  QN("1.2.3", "VALUE_ADDED_ENROLMENT_PCT", "Students enrolled in certificate / add-on programmes as against the total number of students during the year"),
  QL("1.3.1", "Institution integrates crosscutting issues relevant to professional ethics, gender, human values, environment and sustainability into the curriculum", "1.3.1"),
  TYPED("1.3.2", "Courses that include experiential learning through project work / field work / internship during the year"),
  QN("1.3.3", "PROJECT_WORK_PCT", "Students undertaking project work / field work / internships"),
  ...FEEDBACK,
  ...C2_START,
  ...C2_TEACHERS,
  QL("2.5.1", "Mechanism of internal assessment is transparent and robust in terms of frequency and mode", "2.5.1"),
  QL("2.5.2", "Mechanism to deal with internal examination related grievances is transparent, time-bound and efficient", "2.5.1"),
  ...C2_END,
];
const AFFILIATED_C4_C7 = [...C4, ...C4_END, ...C5, ...C6_START, QL("6.3.5", "Performance appraisal system for teaching and non-teaching staff", "6.3.1"), ...C6_END, ...C7];

export const AQAR_FORMS: Record<AqarFormCode, readonly AqarRow[]> = {
  AFFILIATED_UG: [
    ...AFFILIATED_C1_C2,
    QN("3.1.1", "RESEARCH_GRANTS", GRANTS),
    N("3.1.2", "fundedDepartments", DEPARTMENTS),
    QN("3.1.3", "IPR_WORKSHOPS", WORKSHOPS),
    QN("3.2.1", "PAPERS_PER_TEACHER", PAPERS),
    QN("3.2.2", "BOOKS_PER_TEACHER", BOOKS),
    ...extension("3.3", "3.4", "3.3.1"),
    ...AFFILIATED_C4_C7,
  ],
  AFFILIATED_PG: [
    ...AFFILIATED_C1_C2,
    QN("3.1.1", "RESEARCH_GRANTS", GRANTS),
    TYPED("3.1.2", GUIDES),
    N("3.1.3", "fundedDepartments", DEPARTMENTS),
    QL("3.2.1", INNOVATION),
    QN("3.2.2", "IPR_WORKSHOPS", WORKSHOPS),
    TYPED("3.3.1", "Ph.D.s registered per eligible teacher during the year: how many registered, and how many recognised guides"),
    QN("3.3.2", "PAPERS_PER_TEACHER", PAPERS),
    QN("3.3.3", "BOOKS_PER_TEACHER", BOOKS),
    ...extension("3.4", "3.5", "3.3.1"),
    ...AFFILIATED_C4_C7,
  ],
  AUTONOMOUS: [
    QL("1.1.1", "Curricula developed and implemented have relevance to the local, national, regional and global developmental needs, reflected in the programme and course outcomes", "1.1.1"),
    QN("1.1.2", "SYLLABUS_REVISION_PCT", "Programmes where syllabus revision was carried out during the year"),
    QN("1.1.3", "EMPLOYABILITY_COURSES_PCT", "Courses focusing on employability / entrepreneurship / skill development offered during the year"),
    QN("1.2.1", "NEW_COURSES_PCT", "New courses introduced across all programmes offered during the year"),
    QN("1.2.2", "CBCS_PCT", "Programmes offered through Choice Based Credit System (CBCS) / elective course system"),
    QL("1.3.1", "Institution integrates cross-cutting issues relevant to professional ethics, gender, human values, environment and sustainability into the curriculum", "1.3.1"),
    QN("1.3.2", "VALUE_ADDED_COURSES", "Value-added courses for imparting transferable and life skills offered during the year"),
    QN("1.3.3", "VALUE_ADDED_ENROLMENT_PCT", "Students enrolled in the courses under 1.3.2 above"),
    QN("1.3.4", "PROJECT_WORK_PCT", "Students undertaking field work / projects / internships / student projects"),
    ...FEEDBACK,
    ...C2_START,
    QL("2.3.4", "Preparation and adherence to academic calendar and teaching plans by the institution"),
    ...C2_TEACHERS,
    QN("2.5.1", "RESULT_DAYS", "Days from the last semester-end / year-end examination till the declaration of results during the year"),
    QN("2.5.2", "EVAL_GRIEVANCE_PCT", "Students' complaints / grievances against evaluation against the number who appeared during the year"),
    QL("2.5.3", "IT integration and reforms in the examination procedures and processes including Continuous Internal Assessment (CIA)", "2.5.3", "2.5.4"),
    ...C2_END,
    QL("3.1.1", "The institution's research facilities are frequently updated and there is a well defined policy for promotion of research on its website", "3.1.1"),
    QN("3.1.2", "SEED_MONEY", "Seed money provided by the institution to its teachers for research during the year (INR in lakhs)"),
    TYPED("3.1.3", "Teachers who were awarded national / international fellowships for advanced studies / research during the year"),
    QN("3.2.1", "RESEARCH_GRANTS", GRANTS),
    N("3.2.2", "teachersWithProjects", "Teachers having research projects during the year"),
    TYPED("3.2.3", GUIDES),
    N("3.2.4", "fundedDepartments", DEPARTMENTS),
    QL("3.3.1", INNOVATION, "3.3.1"),
    QN("3.3.2", "IPR_WORKSHOPS", WORKSHOPS),
    TYPED("3.4.1", "Code of ethics for research: research advisory committee, ethics committee, plagiarism check and the like: which are in place"),
    TYPED("3.4.2", "Ph.D. candidates registered per teacher during the year: how many registered, and how many recognised guides"),
    QN("3.4.3", "PAPERS_PER_TEACHER", PAPERS),
    QN("3.4.4", "BOOKS_PER_TEACHER", BOOKS),
    TYPED("3.4.5", "Bibliometrics of the publications during the year: average citation index in Scopus / Web of Science / PubMed"),
    TYPED("3.4.6", "Bibliometrics of the publications during the year: h-index in Scopus / Web of Science"),
    QN("3.5.1", "CONSULTANCY_REVENUE", "Revenue generated from consultancy and corporate training during the year (INR in lakhs)"),
    TYPED("3.5.2", "Amount spent on developing facilities, training teachers and staff for undertaking consultancy during the year (INR in lakhs)"),
    ...extension("3.6", "3.7", "3.6.1"),
    ...C4,
    TYPED("4.3.4", "Facilities for e-content development: media centre, audio-visual centre, lecture capturing system, mixing equipment: which are in place"),
    ...C4_END,
    ...C5,
    ...C6_START,
    ...C6_END,
    ...C7,
  ],
};

/**
 * Under which name a year's answer is kept. The forms give one number to different questions (3.2.1: papers, innovation,
 * grants), so an answer to a question that is not the undergraduate form's own carries the form's name: a college that
 * becomes autonomous, or opens its first postgraduate programme, never prints an old answer under a new question.
 */
export const answerKey = (form: AqarFormCode, code: string): string => (form === "AUTONOMOUS" || (form === "AFFILIATED_PG" && code.startsWith("3.")) ? `${form}:${code}` : code);
