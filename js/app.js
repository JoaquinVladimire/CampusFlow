
import { auth, db, authPersistence } from "./firebase-config.js";

import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";

import {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
  query, where, orderBy, limit, serverTimestamp, runTransaction,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";


function updateLoadingMessage(message) {
    const element = document.getElementById("loadingMessage");

    if (element) {
        element.textContent = message;
    }
}

function hideLoadingScreen() {
  const screen = document.getElementById("loadingScreen");

  if (screen) {
    screen.classList.add("hide");
  }
}

const $ = id => document.getElementById(id);

const COLLECTIONS = [
  "users", "organizations", "rooms", "events", "reservations",
  "registrations", "attendance", "notifications"
];

const permissions = {
  Administrator: ["dashboard","users","organizations","rooms","events","reservations","registrations","attendance","reports","settings","profile"],
  "Organization Officer": ["dashboard","my-organization","events","reservations","registrations","attendance","settings","profile"],
  "Organization Adviser": ["dashboard","assigned-organization","event-review","attendance","reports","settings","profile"],
  Student: ["dashboard","browse-events","my-registrations","attendance-history","profile"]
};

const pageLabels = {
  dashboard:"Dashboard",
  users:"User Management",
  organizations:"Organization Management",
  "my-organization":"My Organization",
  "assigned-organization":"Assigned Organization",
  rooms:"Room Management",
  events:"Event Management",
  reservations:"Reservation Management",
  registrations:"Registrations",
  attendance:"Attendance Management",
  "event-review":"Event Review",
  "browse-events":"Browse Events",
  "my-registrations":"My Registrations",
  "attendance-history":"Attendance History",
  reports:"Reports",
  settings:"System Settings",
  profile:"My Profile"
};

const navItems = {
  Administrator:[
    ["users","♙","User Management"],
    ["organizations","▤","Organizations"],
    ["rooms","▣","Rooms"],
    ["events","◷","Events"],
    ["reservations","▦","Reservations"],
    ["attendance","✓","Attendance"],
    ["reports","▥","Reports"],
  ],
  "Organization Officer":[
    ["my-organization","▤","My Organization"],
    ["events","◷","Events"],
    ["reservations","▦","Reservations"],
    ["registrations","♙","Registrations"],
    ["attendance","✓","Attendance Monitoring"]
  ],
  "Organization Adviser":[
    ["assigned-organization","▤","Assigned Organization"],
    ["event-review","◷","Event Review"],
    ["attendance","✓","Attendance"],
    ["reports","▥","Reports"]
  ],
  Student:[
    ["browse-events","◷","Browse Events"],
    ["my-registrations","▤","My Registrations"],
    ["attendance-history","✓","Attendance History"]
  ]
};

let currentUser = null;
let currentPage = "dashboard";
let activeCollection = "";
let editingId = null;

let cache = Object.fromEntries(
  COLLECTIONS.map(name => [name, []])
);
let isRegistering = false;
let authReady = false;

const fieldDefinitions = {
  users: [
  ["fullName","Full Name","text"],
  ["email","Email Address","email"],
  ["contactNumber","Contact Number","text"],
  ["organizationId","Organization","organization"],
  ["role","Role","select",[
      "Student",
      "Organization Officer",
      "Organization Adviser",
      "Administrator"
  ]],
  ["status","Status","select",[
      "Active",
      "Inactive",
      "Rejected"
  ]]
],


  organizations: [
    ["organizationName","Organization Name","text"],
    ["acronym","Acronym","text"],
    ["category","Category","text"],
    ["adviserId","Adviser","adviser"],
    ["officerId","Officer","officer"],
    ["description","Description","textarea"],
    ["status","Status","select",["Active","Inactive"]]
  ],

  rooms: [
    ["roomName","Room Name","text"],
    ["building","Building","text"],
    ["floor","Floor","text"],
    ["capacity","Capacity","number"],
    ["roomType","Room Type","text"],
    ["equipment","Equipment","text"],
    ["status","Status","select",["Available","Occupied","Maintenance"]]
  ],

  events: [
    ["title","Event Title","text"],
    ["description","Description","textarea"],
    ["organizationId","Organization","organization"],
    ["venueId","Venue","room"],
    ["eventDate","Event Date","date"],
    ["startTime","Start Time","time"],
    ["endTime","End Time","time"],
    ["expectedParticipants","Expected Participants","number"],

    ["status","Status","select",[
        "Pending",
        "Approved",
        "Rejected",
        "Completed",
        "Cancelled"
    ]]
],

  reservations: [
    ["roomId","Room","room"],
    ["organizationId","Organization","organization"],
    ["reservationDate","Reservation Date","date"],
    ["startTime","Start Time","time"],
    ["endTime","End Time","time"],
    ["purpose","Purpose","text"]
  ],

  registrations: [
    ["eventId","Event","event"],
    ["studentId","Student","student"],
    ["registrationDate","Registration Date","date"],
    ["status","Status","select",["Registered","Cancelled"]]
  ],

  attendance: [
  ["eventId","Event","event"],
  ["studentId","Student","student"],
  ["attendanceDate","Attendance Date","date"],
  ["status","Status","select",
    [
      "Registered",
      "Present",
      "Absent",
      "Late"
    ]
  ]
]
};

const $now = () => {
  const now = new Date();
  const local = new Date(
    now.getTime() - now.getTimezoneOffset() * 60000
  );

  return local.toISOString().slice(0, 10);
};

const records = name => cache[name] || [];

const getById = (name,id) =>
  records(name).find(item => item.id === id);

const isAdmin = () =>
  currentUser?.role === "Administrator";

const isOfficer = () =>
  currentUser?.role === "Organization Officer";

const isAdviser = () =>
  currentUser?.role === "Organization Adviser";

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;",
    "<":"&lt;",
    ">":"&gt;",
    '"':"&quot;",
    "'":"&#39;"
  })[c]);
}

function setMessage(el, message, type="error") {
  if (!el) return;

  el.textContent = message;
  el.className = `message ${type}`;
}

function showToast(message) {
  const toast = $("toast");

  if (!toast) return;

  toast.textContent = message;
  toast.classList.add("show");

  setTimeout(() => {
    toast.classList.remove("show");
  }, 2800);
}

function statusBadge(status) {
  const value = String(status || "Unknown");
  const key = value.toLowerCase();

  const css = [
    "active",
    "available",
    "approved",
    "present",
    "registered"
  ].includes(key)
    ? "status-active"
    : [
        "rejected",
        "cancelled",
        "inactive",
        "absent"
      ].includes(key)
        ? "status-rejected"
        : "status-pending";

  return `
    <span class="status ${css}">
      ${escapeHTML(value)}
    </span>
  `;
}

function organizationName(id) {
  return getById("organizations",id)?.organizationName || "Not assigned";
}

function roomName(id) {
  return getById("rooms",id)?.roomName || "Not assigned";
}

function eventName(id) {
  return getById("events",id)?.title || "Unknown";
}

function userName(id) {
  return getById("users",id)?.fullName || "Unknown";
}

/* =====================================
   FIRESTORE DATA LOADING
===================================== */

async function loadCollection(name) {
  const root = collection(db,name);
  let request;

  
if (name === "users") {

  if (isAdmin()) {

    request = getDocs(root);

  } else if (isOfficer() || isAdviser()) {

    if (!currentUser.organizationId) {
      cache.users = [];
      return [];
    }

    // Only load users from the assigned organization.
    request = getDocs(
      query(
        root,
        where(
          "organizationId",
          "==",
          currentUser.organizationId
        )
      )
    );

  } else {

    cache.users = [currentUser];
    return cache.users;

  }
}else if (name === "events") {

    if (isAdmin()) {
      request = getDocs(root);
    } else if (isOfficer() || isAdviser()) {
      request = getDocs(
        query(
          root,
          where("organizationId","==",currentUser.organizationId)
        )
      );
    } else {
      request = getDocs(
        query(root,where("status","==","Approved"))
      );
    }

  } else if (name === "reservations") {

    if (isAdmin()) {
      request = getDocs(root);
    } else if (isOfficer()) {
      request = getDocs(
        query(
          root,
          where("organizationId","==",currentUser.organizationId)
        )
      );
    } else {
      cache[name] = [];
      return cache[name];
    }

  } else if (
    name === "registrations" ||
    name === "attendance"
  ) {

    if (isAdmin()) {
      request = getDocs(root);
    } else if (currentUser.role === "Student") {
      request = getDocs(
        query(
          root,
          where("studentId","==",currentUser.id)
        )
      );
    } else {
      request = getDocs(
        query(
          root,
          where("organizationId","==",currentUser.organizationId)
        )
      );
    }

  } else if (name === "notifications") {

    cache[name] = [];

    return [];

} else {
    request = getDocs(root);
  }

  const snap = await request;

  cache[name] = snap.docs.map(item => ({
    id:item.id,
    ...item.data()
  }));
  console.log(
  "ATTENDANCE LOADED:",
  cache.attendance
);

  return cache[name];
}

async function refreshData(names=COLLECTIONS) {
  await Promise.all(
    names.map(loadCollection)
  );
}

async function writeNotification(
  userId,
  title,
  message,
  type="info"
) {
  if (!userId) return;

  const ref = doc(collection(db,"notifications"));

  await setDoc(ref,{
    userId,
    title,
    message,
    type,
    read:false,
    createdAt:serverTimestamp()
  });
}

async function audit(
  action,
  collectionName,
  recordId,
  details={}
) {
  console.info("CampusFlow action", {
    action,
    collectionName,
    recordId,
    details
  });
}

/* =====================================
   AUTHENTICATION
===================================== */

window.showAuth = section => {
  ["login","register","forgot"].forEach(name => {
    $(name+"Section").classList.add("hidden");
  });

  $(section+"Section").classList.remove("hidden");

  document.querySelectorAll(".message").forEach(el => {
    el.textContent = "";
    el.className = "message";
  });
};

window.togglePassword = (id,button) => {
  const input = $(id);

  if (!input) return;

  const visible = input.type === "password";

  input.type = visible ? "text" : "password";
  button.textContent = visible ? "Hide" : "Show";
};

/* LOGIN */

$("loginForm").addEventListener("submit",async e => {
  e.preventDefault();

  const email = $("loginEmail").value.trim().toLowerCase();
  const password = $("loginPassword").value;

  try {
    await authPersistence;

    await signInWithEmailAndPassword(
      auth,
      email,
      password
    );

  } catch (error) {
    setMessage(
      $("loginMessage"),
      friendlyAuthError(error)
    );
  }
});

/* REGISTER */
$("regRole").addEventListener("change", function () {

    const isStudent = this.value === "Student";

    $("courseField").style.display =
        isStudent ? "block" : "none";

    $("yearLevelField").style.display =
        isStudent ? "block" : "none";

    $("regCourse").required = isStudent;
    $("regYearLevel").required = isStudent;
});

$("regRole").dispatchEvent(new Event("change"));

$("registerForm").addEventListener("submit", async e => {
    e.preventDefault();

    const fullName = $("regName").value.trim();
    const email = $("regEmail").value.trim().toLowerCase();
    const contactNumber = $("regContact").value.trim();
    const requested = $("regRole").value;

    const yearLevel =
        requested === "Student"
            ? $("regYearLevel").value
            : "";

    const course =
        requested === "Student"
            ? $("regCourse").value
            : "";

    const password = $("regPassword").value;
    const confirm = $("confirmPassword").value;
    const message = $("registerMessage");

    const phoneRegex = /^(09\d{9}|\+639\d{9})$/;

    if (!phoneRegex.test(contactNumber)) {
        return setMessage(
            message,
            "Please enter a valid mobile number (09XXXXXXXXX or +639XXXXXXXXX)."
        );
    }

    if (password.length < 8) {
        return setMessage(
            message,
            "Password must contain at least 8 characters."
        );
    }

    if (password !== confirm) {
        return setMessage(
            message,
            "Passwords do not match."
        );
    }

    if (
        ![
            "Student",
            "Organization Officer",
            "Organization Adviser"
        ].includes(requested)
    ) {
        return setMessage(
            message,
            "Invalid requested role."
        );
    }

    if (requested === "Student") {

        if (!course) {
            return setMessage(
                message,
                "Please select a course."
            );
        }

        if (!yearLevel) {
            return setMessage(
                message,
                "Please select a year level."
            );
        }
    }

    const privilegedRequest =
        requested !== "Student";

    try {

        isRegistering = true;

        const credential =
            await createUserWithEmailAndPassword(
                auth,
                email,
                password
            );

        await setDoc(
            doc(
                db,
                "users",
                credential.user.uid
            ),
            {
                uid: credential.user.uid,
                fullName,
                email,
                contactNumber,
                course,
                yearLevel,
                role: "Student",

                ...(privilegedRequest
                    ? { requestedRole: requested }
                    : {}),

                status:
                    privilegedRequest
                        ? "Pending"
                        : "Active",

                organizationId: "",

                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            }
        );

        $("registerForm").reset();

        await signOut(auth);

        window.showAuth("login");

        setMessage(
            $("loginMessage"),
            privilegedRequest
                ? "Account created. Your role request is awaiting administrator approval."
                : "Account created successfully. You may now sign in.",
            "success"
        );

    } catch (error) {

        console.error(
            "REGISTER ERROR:",
            error.code,
            error.message
        );

        alert(
            (error.code || "NO_CODE") +
            "\n" +
            error.message
        );

    } finally {

        isRegistering = false;

    }

});

/* FORGOT PASSWORD */

$("forgotForm").addEventListener("submit",async e => {
  e.preventDefault();

  const email = $("forgotEmail").value.trim().toLowerCase();

  try {
    await sendPasswordResetEmail(auth,email);

    setMessage(
      $("forgotMessage"),
      "If an account exists for this email, a password reset link has been sent.",
      "success"
    );

  } catch (error) {
    setMessage(
      $("forgotMessage"),
      friendlyAuthError(error)
    );
  }
});

function friendlyAuthError(error) {
  const map = {
    "auth/invalid-email":"Please enter a valid email address.",
    "auth/user-not-found":"Invalid email or password.",
    "auth/wrong-password":"Invalid email or password.",
    "auth/invalid-credential":"Invalid email or password.",
    "auth/email-already-in-use":"This email is already registered.",
    "auth/weak-password":"Password must contain at least 8 characters.",
    "auth/too-many-requests":"Too many attempts. Please try again later.",
    "auth/network-request-failed":"Network error. Check your connection."
  };

  return map[error?.code] ||
    "Unable to complete the request. Please try again.";
}

/* =====================================
   AUTO LOGIN / AUTH STATE
===================================== */

onAuthStateChanged(auth, async firebaseUser => {

  if (isRegistering) return;

  authReady = true;

  if (!firebaseUser) {
    currentUser = null;

    $("appPage").classList.add("hidden");
    $("authPage").classList.remove("hidden");

    window.showAuth("login");

    hideLoadingScreen();
    return;
  }

  try {
    const profileSnap = await getDoc(
      doc(db, "users", firebaseUser.uid)
    );

    if (!profileSnap.exists()) {
      await signOut(auth);

      setMessage(
        $("loginMessage"),
        "Your account profile is missing. Contact the administrator."
      );

      hideLoadingScreen();
      return;
    }

    const profile = profileSnap.data();

    if (profile.status !== "Active") {
      await signOut(auth);

      setMessage(
        $("loginMessage"),
        profile.status === "Pending"
          ? "Your account is awaiting administrator approval."
          : "Your account is not active. Contact the administrator."
      );

      hideLoadingScreen();
      return;
    }

    currentUser = {
      id: firebaseUser.uid,
      ...profile
    };

    await refreshData();

    enterApplication();

    hideLoadingScreen();

  } catch (error) {
    console.error("CampusFlow loading error:", error);

    showToast("Unable to load your CampusFlow profile.");

    await signOut(auth);

    hideLoadingScreen();
  }

});

/* LOGOUT */

window.logout = async () => {
  try {
    await signOut(auth);
  } catch (error) {
    console.error(error);
    showToast("Unable to sign out.");
  }
};

/* =====================================
   APPLICATION NAVIGATION
===================================== */

function enterApplication() {
  $("authPage").classList.add("hidden");
  $("appPage").classList.remove("hidden");

  updateUserDisplay();
  buildNavigation();

  navigate("dashboard");
}

function updateUserDisplay() {
  const name = currentUser.fullName || currentUser.email;
  const initial = name.charAt(0).toUpperCase();

  $("sidebarName").textContent = name;
  $("sidebarRole").textContent = currentUser.role;
  $("sidebarAvatar").textContent = initial;
  $("topAvatar").textContent = initial;
  $("topName").textContent = name;
}

function buildNavigation() {
  $("managementNav").innerHTML =
    (navItems[currentUser.role] || []).map(item => `
      <button class="nav-item" data-page="${item[0]}">
        <span>${item[1]}</span>${item[2]}
      </button>
    `).join("");

  document.querySelectorAll(".nav-item").forEach(button => {
    button.addEventListener("click",() => {
      navigate(button.dataset.page);
    });
  });
}

async function navigate(page) {
  console.log("ROLE:", currentUser.role);
console.log("PAGE:", page);
console.log("PERMISSIONS:", permissions[currentUser.role]);
  if (
    !currentUser ||
    !(permissions[currentUser.role] || []).includes(page)
  ) {
    showToast("Access denied.");
    return;
  }

  currentPage = page;

  $("pageHeading").textContent =
    pageLabels[page] || "Dashboard";

  document.querySelectorAll(".nav-item").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.page === page
    );
  });

  $("sidebar").classList.remove("open");

  try {

    const profileSnap = await getDoc(
        doc(db, "users", currentUser.id)
    );

    if (profileSnap.exists()) {
        currentUser = {
            id: currentUser.id,
            ...profileSnap.data()
        };
    }

    await refreshData();

    if (page === "dashboard") {
        await renderDashboard();
    } else if (page === "profile") {
        await renderProfile();
    } else if (page === "reports") {
        renderReports();
    } else if (page === "settings") {
        renderSettings();
    } else {
        renderManagementPage(page);
    }

} catch (error) {

  console.error("NAVIGATION ERROR:", {
    code: error.code,
    message: error.message,
    page: currentPage
  });

  $("pageContent").innerHTML = `
    <div class="content-card">
      <div class="empty-state">
        Unable to load records.
        ${escapeHTML(error.code || error.message)}
      </div>
    </div>
  `;
}
}

window.navigate = navigate;

/* =====================================
   DASHBOARD
===================================== */

async function renderDashboard() {
  const role = currentUser.role;

  console.log(
  "CURRENT USER ID:",
  currentUser.id
);

console.log(
  "CURRENT USER ORG:",
  currentUser.organizationId
);

console.log(
  "ORGANIZATIONS:",
  records("organizations")
);

  let orgEvents = [];

if (isAdviser()) {

  const myOrganizations = records("organizations")
    .filter(o => o.adviserId === currentUser.id)
    .map(o => o.id);

  orgEvents = records("events")
    .filter(e =>
      myOrganizations.includes(e.organizationId)
    );

} else {

  orgEvents = records("events")
    .filter(e =>
      !currentUser.organizationId ||
      e.organizationId === currentUser.organizationId
    );

}

  const orgReservations = records("reservations").filter(r =>
    !currentUser.organizationId ||
    r.organizationId === currentUser.organizationId
  );

  let stats = [];

  if (isAdmin()) {
    stats = [
      ["Total Users",records("users").length,"♙"],
      ["Organizations",records("organizations").length,"▤"],
      ["Total Events",records("events").length,"◷"],
      ["Room Facilities",records("rooms").length,"▣"]
    ];

  } else if (isOfficer()) {
    stats = [
      [
        "My Organization",
        records("organizations").filter(
          o => o.id === currentUser.organizationId
        ).length,
        "▤"
      ],
      ["My Events",orgEvents.length,"◷"],
      ["Reservations",orgReservations.length,"▣"],
      [
        "Registrations",
        records("registrations").filter(r =>
          orgEvents.some(e => e.id === r.eventId)
        ).length,
        "♙"
      ]
    ];

    console.log(
  "CURRENT USER",
  currentUser
);

console.log(
  records("organizations")
);
  } else if (isAdviser()) {

  const myOrgId = currentUser.organizationId;

  const adviserEvents = records("events").filter(
    e => e.organizationId === myOrgId
  );

  const adviserAttendance = records("attendance").filter(
    a => a.organizationId === myOrgId
  );

  stats = [
    [
      "Assigned Organizations",
      myOrgId ? 1 : 0,
      "▤"
    ],
    [
      "Events",
      adviserEvents.length,
      "◷"
    ],
    [
      "Pending Reviews",
      adviserEvents.filter(
        e => e.status === "Pending"
      ).length,
      "◉"
    ],
    [
      "Attendance Records",
      adviserAttendance.length,
      "✓"
    ]
  ];

  } else {
    stats = [
      [
        "Available Events",
        records("events").filter(
         e =>
            e.status === "Approved" &&
            e.eventDate &&
            e.eventDate >= $now()
        ).length,
        "◷"
      ],
      [
        "My Registrations",
        records("registrations").filter(
          r => r.studentId === currentUser.id
        ).length,
        "▤"
      ],
      [
        "Attendance Records",
        records("attendance").filter(
          a => a.studentId === currentUser.id
        ).length,
        "✓"
      ],
      ["Account Status",currentUser.status,"◉"]
    ];
  }

  const visibleEvents = records("events").filter(e =>
    (
      isAdmin() ||
      isOfficer() ||
      isAdviser() ||
      (
        e.status === "Approved" &&
        e.eventDate &&
        e.eventDate >= $now()
      )
    ) &&
    (
      !currentUser.organizationId ||
      isAdmin() ||
      e.organizationId === currentUser.organizationId ||
      currentUser.role === "Student"
    )
);

  $("pageContent").innerHTML = `
    <section class="welcome-banner">
      <span class="eyebrow">CAMPUS OVERVIEW</span>

      <h2>
        Welcome back, ${escapeHTML(currentUser.fullName)}!
      </h2>

      <p>Here's what's happening in your campus today.</p>

      <small>
        ${escapeHTML(role)} · CampusFlow Workspace
      </small>
    </section>

    <div class="stats-grid">
      ${stats.map(s => `
        <div class="stat-card">
          <div class="stat-top">
            <p>${s[0]}</p>
            <div class="stat-icon">${s[2]}</div>
          </div>

          <h2>${escapeHTML(s[1])}</h2>
          <p>Current overview</p>
        </div>
      `).join("")}
    </div>

    <div class="dashboard-grid">

      <div class="content-card">
        <div class="section-heading">
          <div>
            <h2>Recent Events</h2>
            <p>Latest campus activities</p>
          </div>

          <button class="action-btn"
            onclick="navigate('${role==="Student"?"browse-events":"events"}')">
            View All
          </button>
        </div>

        ${visibleEvents.slice(0,5).map(e => `
          <div class="detail-row">
            <div>
              <strong>${escapeHTML(e.title)}</strong>

              <div style="color:var(--muted);margin-top:5px">
                ${escapeHTML(e.eventDate || "Date not set")}
              </div>
            </div>

            ${statusBadge(e.status)}
          </div>
        `).join("") || `
          <div class="empty-state">
            No events available.
          </div>
        `}
      </div>

      <div class="content-card">
        <h3>Quick Information</h3>

        <div class="detail-row">
          <span>Account Role</span>
          <strong>${escapeHTML(role)}</strong>
        </div>

        <div class="detail-row">
          <span>Account Status</span>
          ${statusBadge(currentUser.status)}
        </div>

        <div class="detail-row">
          <span>Organization</span>
          <strong>
            ${escapeHTML(organizationName(currentUser.organizationId))}
          </strong>
        </div>

        <button class="add-btn"
          style="width:100%;margin-top:20px"
          onclick="navigate('profile')">
          View My Profile
        </button>
      </div>

    </div>
  `;
}

/* =====================================
   MANAGEMENT PAGES
===================================== */

const pageCollections = {
  users:"users",
  organizations:"organizations",
  "my-organization":"organizations",
  "assigned-organization":"organizations",
  rooms:"rooms",
  events:"events",
  reservations:"reservations",
  registrations:"registrations",
  attendance:"attendance",
  "browse-events":"events",
  "my-registrations":"registrations",
  "attendance-history":"attendance",
  "event-review":"events"
};

function scopedRecords(page,collectionName) {
  let list = [...records(collectionName)];

  console.log(
  "ATTENDANCE LIST BEFORE:",
  list
);

console.log(
  "CURRENT ORG:",
  currentUser.organizationId
);
  if (page === "my-organization") {
    list = list.filter(
      r => r.id === currentUser.organizationId
    );
  }

  if (page === "assigned-organization") {
    list = list.filter(
        r => r.id === currentUser.organizationId
    );
}

  if (
    page === "my-registrations" ||
    page === "attendance-history"
  ) {
    list = list.filter(
      r => r.studentId === currentUser.id
    );
  }

  if (isOfficer()) {

  if (
    collectionName === "events" ||
    collectionName === "reservations"
  ) {
    list = list.filter(
      r => r.organizationId === currentUser.organizationId
    );
  }

  if (
    collectionName === "registrations" ||
    collectionName === "attendance"
  ) {
    list = list.filter(r =>
      records("events").some(e =>
        e.id === r.eventId &&
        e.organizationId === currentUser.organizationId
      )
    );
  }
}

if (isAdviser()) {

  if (
    collectionName === "attendance"
  ) {

    console.table(records("attendance"));

    list = [...records("attendance")];

  }

}

if (isOfficer()) {

  if (
    collectionName === "events" ||
    collectionName === "reservations"
  ) {
    list = list.filter(
      r => r.organizationId === currentUser.organizationId
    );
  }

  if (
    collectionName === "registrations" ||
    collectionName === "attendance"
  ) {
    list = list.filter(r =>
      records("events").some(e =>
        e.id === r.eventId &&
        e.organizationId === currentUser.organizationId
      )
    );
  }

}

if (isAdviser()) {

  if (
    collectionName === "attendance"
  ) {

    list = list.filter(
      r =>
        String(r.organizationId).trim() ===
        String(currentUser.organizationId).trim()
    );

    console.table(list);

  }

}

 if (page === "browse-events") {
  const today = $now();

  list = list.filter(r =>
    r.status === "Approved" &&
    (!r.eventDate || r.eventDate >= today)
  );
}

  if (page === "event-review") {
  list = list.filter(
    r => r.organizationId === currentUser.organizationId
  );
}

  return list;
}

function renderManagementPage(page) {
  const collectionName = pageCollections[page];

  if (!collectionName) return;

  activeCollection = collectionName;

  const list = scopedRecords(page,collectionName);

  const cols = {
    users:[
  "Full Name",
  "Email",
  "Role",
  "Organization",
  "Contact Number",
  "Status"
],
    organizations:[
      "Organization Name","Acronym","Category",
      "Adviser","Officer","Status"
    ],
    rooms:[
      "Room Name","Building","Capacity","Room Type","Status"
    ],
    events:[
      "Title","Organization","Date","Venue","Status"
    ],
    reservations:[
      "Purpose","Organization","Room","Date","Status"
    ],
    registrations:[
      "Event","Student","Registration Date","Status"
    ],
    attendance:[
      "Event","Student","Attendance Date","Status"
    ]
  };

  const labels = {
    users:"Users",
    organizations:"Organizations",
    rooms:"Rooms",
    events:"Events",
    reservations:"Reservations",
    registrations:"Registrations",
    attendance:"Attendance"
  };

  $("pageContent").innerHTML = `
    <div class="section-heading">
      <div>
        <h2>${pageLabels[page]}</h2>
        <p>
          Manage and monitor
          ${labels[collectionName].toLowerCase()}.
        </p>
      </div>

      ${
        [
          "my-organization",
          "assigned-organization",
          "browse-events",
          "my-registrations",
          "attendance-history",
          "event-review"
        ].includes(page) ||
        collectionName === "users"
          ? ""
          : `
            <button class="add-btn"
              onclick="openRecordModal('${collectionName}')">
              + Add New
            </button>
          `
      }
    </div>

    <div class="content-card">
      <div class="table-tools">

        <input type="search"
          class="search-input"
          id="tableSearch"
          placeholder="Search ${labels[collectionName].toLowerCase()}..."
          oninput="filterTable()">

        <select class="filter-select"
          id="statusFilter"
          onchange="filterTable()">

          <option value="">All Statuses</option>

          ${
            [
              "Active","Available","Pending","Approved",
              "Rejected","Present","Absent","Registered",
              "Cancelled","Inactive"
            ].map(x => `<option>${x}</option>`).join("")
          }

        </select>
      </div>

      <div class="table-wrapper">
        <table>
          <thead>
            <tr>
              <th>ID</th>
              ${cols[collectionName].map(c => `<th>${c}</th>`).join("")}
              <th>Actions</th>
            </tr>
          </thead>

          <tbody id="tableBody">
            ${
              list.length
                ? list.map(r => `
                    <tr>
  <td title="${escapeHTML(r.id)}">
    ${escapeHTML(r.id.substring(0,10))}...
  </td>
  ${renderCells(collectionName,r)}
  <td>${renderActions(page,collectionName,r)}</td>
</tr>

                  `).join("")
                : `
                  <tr>
                    <td colspan="${cols[collectionName].length+2}">
                      <div class="empty-state">
                        No records found.
                      </div>
                    </td>
                  </tr>
                `
            }
          </tbody>
        </table>
      </div>

      <p style="font-size:10px;color:var(--muted);margin-top:15px">
        Showing ${list.length} record(s)
      </p>
    </div>
  `;
}

function renderCells(name,r) {
  const map = {
    users:[
  r.fullName,
  r.email,
  r.role,
  organizationName(r.organizationId),
  r.contactNumber,
  r.status
],


    organizations:[
      r.organizationName,
      r.acronym,
      r.category,
      userName(r.adviserId),
      userName(r.officerId || r.presidentId),
      r.status
    ],

    rooms:[
      r.roomName,
      r.building,
      r.capacity,
      r.roomType,
      r.status
    ],

    events:[
      r.title,
      organizationName(r.organizationId),
      r.eventDate,
      roomName(r.venueId),
      r.status
    ],

    reservations:[
      r.purpose,
      organizationName(r.organizationId),
      roomName(r.roomId),
      r.reservationDate,
      r.status
    ],

    registrations:[
      eventName(r.eventId),
      userName(r.studentId),
      r.registrationDate,
      r.status
    ],

    attendance:[
  eventName(r.eventId),
  userName(r.studentId),
  r.attendanceDate,
  r.status
]
  };

  const cells = map[name] || [];

  return cells.map((v,i) => `
    <td>
      ${
        i === cells.length-1
          ? statusBadge(v)
          : escapeHTML(v ?? "")
      }
    </td>
  `).join("");
}

function renderActions(page,name,r) {

  // Students cannot edit or delete attendance.
  if (
    page === "attendance-history" ||
    (name === "attendance" && currentUser.role === "Student")
  ) {
    return "View only";
  }

  if (page === "browse-events") {

    if (
    currentUser.organizationId &&
    r.organizationId !== currentUser.organizationId
  ) {
    return "Not Eligible";
  }

    const registered = records("registrations").find(x =>
      x.eventId === r.id &&
      x.studentId === currentUser.id
    );

    return registered
      ? statusBadge(registered.status || "Registered")
      : `
        <button class="action-btn"
          onclick="registerForEvent('${r.id}')">
          Register
        </button>
      `;
  }

  if (page === "my-registrations") {
    return `
      <button class="action-btn delete"
        onclick="cancelRegistration('${r.id}')">
        Cancel
      </button>
    `;
  }

  if (page === "event-review") {

  if (r.status === "Pending") {
    return `
      <button class="action-btn"
        onclick="changeStatus('events','${r.id}','Approved')">
        Approve
      </button>

      <button class="action-btn delete"
        onclick="changeStatus('events','${r.id}','Rejected')">
        Reject
      </button>
    `;
  }

  return `
    <span class="status ${
      r.status === "Approved"
        ? "status-active"
        : "status-rejected"
    }">
      ${r.status}
    </span>
  `;
}

  if (
    name === "users" &&
    r.requestedRole &&
    r.status === "Pending" &&
    isAdmin()
  ) {
    return `
      <button class="action-btn"
        onclick="approveRole('${r.id}')">
        Approve
      </button>

      <button class="action-btn delete"
        onclick="rejectRole('${r.id}')">
        Reject
      </button>

      <button class="action-btn"
        onclick="editRecord('users','${r.id}')">
        Assign Org
      </button>
    `;
  }

  if (
    name === "reservations" &&
    isAdmin() &&
    r.status === "Pending"
  ) {
    return `
      <button class="action-btn"
        onclick="changeStatus('reservations','${r.id}','Approved')">
        Approve
      </button>

      <button class="action-btn delete"
        onclick="changeStatus('reservations','${r.id}','Rejected')">
        Reject
      </button>
    `;
  }

  if (
    name === "events" &&
    isOfficer() &&
    r.organizationId !== currentUser.organizationId
  ) {
    return "View only";
  }

  if (
    ["my-organization","assigned-organization"].includes(page)
  ) {
    return "View only";
  }

  if (name === "users" && !isAdmin()) {
    return "View only";
  }

  if (name === "attendance") {

  if (isAdviser()) {
    return "View only";
  }

  if (isOfficer() || isAdmin()) {
    return `
      <button class="action-btn"
        onclick="editRecord('attendance','${r.id}')">
        Edit Status
      </button>
    `;
  }

}

  return `
    <button class="action-btn"
      onclick="editRecord('${name}','${r.id}')">
      Edit
    </button>

    <button class="action-btn delete"
      onclick="deleteRecord('${name}','${r.id}')">
      Delete
    </button>
  `;
}

function nameIsAttendance(name) {
  return name === "attendance";
}

/* =====================================
   FIRESTORE CRUD / RECORD FORMS
===================================== */

function selectOptions(type,selected) {
  let items = [];

  if (type === "organization") {
    items = records("organizations").map(x => [
      x.id,
      x.organizationName
    ]);
  }

if (type === "room") {
  items = records("rooms")
    .filter(x =>
      String(x.status || "").toLowerCase() === "available"
    )
    .map(x => [
      x.id,
      x.roomName
    ]);
}

if (type === "event") {
  items = records("events")
    .filter(x =>
      ["Approved", "Completed"].includes(x.status)
    )
    .map(x => [
      x.id,
      x.title
    ]);
}

  if (type === "student") {
    items = records("users")
      .filter(x => x.role === "Student" && x.status === "Active")
      .map(x => [x.id,x.fullName]);
  }

  if (type === "adviser") {
    items = records("users")
      .filter(x =>
        x.role === "Organization Adviser" &&
        x.status === "Active"
      )
      .map(x => [x.id,x.fullName]);
  }

  if (type === "officer") {
    items = records("users")
      .filter(x =>
        x.role === "Organization Officer" &&
        x.status === "Active"
      )
      .map(x => [x.id,x.fullName]);
  }

  return items.map(([id,label]) => `
    <option value="${escapeHTML(id)}"
      ${id === selected ? "selected" : ""}>
      ${escapeHTML(label)}
    </option>
  `).join("");
}

window.openRecordModal = (name,record=null) => {
  if (name === "users" && !isAdmin()) {
    return showToast("Access denied.");
  }

  if (name === "organizations" && !isAdmin()) {
    return showToast("Access denied.");
  }

  if (name === "rooms" && !isAdmin()) {
    return showToast("Access denied.");
  }

  if (name === "events" && !(isAdmin() || isOfficer())) {
    return showToast("Access denied.");
  }

  if (name === "reservations" && !(isAdmin() || isOfficer())) {
    return showToast("Access denied.");
  }

  if (
    ["registrations","attendance"].includes(name) &&
    !isAdmin() &&
    !isOfficer() &&
    !isAdviser()
  ) {
    return showToast("Access denied.");
  }

  activeCollection = name;
  editingId = record?.id || null;

  const defs = fieldDefinitions[name] || [];

  $("modalTitle").textContent =
    record ? "Edit Record" : "Add New Record";

  let html = `<form id="recordForm">`;

  defs.forEach(([key,label,type,options]) => {
    let value = record?.[key] ?? "";

    if (
        name === "events" &&
        key === "status" &&
        isOfficer()
    ) {
        return;
    }

    if (!record && key === "status") {
      value = options?.[0] || "";
    }

    if (
      name === "events" &&
      key === "organizationId" &&
      isOfficer()
    ) {
      value = currentUser.organizationId;
    }

    if (
      name === "reservations" &&
      key === "organizationId" &&
      isOfficer()
    ) {
      value = currentUser.organizationId;
    }

    if (
      (name === "events" || name === "reservations") &&
      key === "organizationId" &&
      isOfficer()
    ) {
      html += `
        <div class="form-group">
          <label>${label}</label>

          <input
            value="${escapeHTML(organizationName(value))}"
            disabled>

          <input type="hidden"
            name="${key}"
            value="${escapeHTML(value)}">
        </div>
      `;

    } else {
      html += `
        <div class="form-group">
          <label>${label}</label>
      `;

      if (type === "select") {
        html += `
          <select name="${key}" required>
            ${options.map(o => `
              <option ${value === o ? "selected" : ""}>
                ${o}
              </option>
            `).join("")}
          </select>
        `;

      } else if ([
        "organization",
        "room",
        "event",
        "student",
        "adviser",
        "officer"
      ].includes(type)) {
        html += `
          <select
  name="${key}"
  required
  ${name === "attendance" && key === "eventId"
    ? 'onchange="updateAttendanceEventDate(this.value)"'
    : ""}
>
  <option value="">Select ${label}</option>
  ${selectOptions(type,value)}
</select>
        `;

      } else if (type === "textarea") {
        html += `
          <textarea name="${key}" rows="3" required>${escapeHTML(value)}</textarea>
        `;

      } else {
        html += `
          <input
  type="${type}"
  name="${key}"
  value="${escapeHTML(value)}"
  ${type === "number" ? 'min="0"' : ""}
  ${name === "attendance" && key === "attendanceDate"
    ? "readonly"
    : ""}
  required>
        `;
      }

      html += "</div>";
    }
  });

  html += `
    <div class="modal-actions">
      <button type="button"
        class="secondary-btn"
        onclick="closeModal()">
        Cancel
      </button>

      <button type="submit" class="primary-btn">
        ${record ? "Save Changes" : "Create Record"}
      </button>
    </div>
  </form>`;

  $("modalBody").innerHTML = html;
  $("modalOverlay").classList.remove("hidden");

  $("recordForm").addEventListener("submit",saveRecord);
};
window.updateAttendanceEventDate = eventId => {

  const selectedEvent = getById("events", eventId);

  const dateField =
    $("recordForm")?.elements.attendanceDate;

  if (dateField) {
    dateField.value =
      selectedEvent?.eventDate || "";
  }

};

/* EDIT RECORD */

window.editRecord = async (name,id) => {
  if (
    name === "attendance" &&
    isAdviser()
  ) {
    return showToast(
      "Attendance records are view-only for advisers."
    );
  }

  const item = getById(name,id);

  if (item) {
    window.openRecordModal(name,item);
  }

};

/* SAVE RECORD */

async function saveRecord(e) {
  e.preventDefault();

  const payload = Object.fromEntries(
    new FormData(e.target).entries()
  );

  try {
    if (payload.capacity !== undefined) {
      payload.capacity = Number(payload.capacity);
    }

    if (payload.expectedParticipants !== undefined) {
      payload.expectedParticipants =
        Number(payload.expectedParticipants);
    }

    if (
      nameIsAttendance(activeCollection) &&
      payload.eventId
    ) {
      payload.organizationId =
        getById("events",payload.eventId)?.organizationId || "";
    }

    const name = activeCollection;
    // STUDENT ATTENDANCE PERMISSION
if (
  name === "attendance" &&
  !(isAdmin() || isOfficer() || isAdviser())
) {
  throw new Error(
    "Students may only view attendance records."
  );
}

// ROOM AVAILABILITY VALIDATION
if (name === "events" || name === "reservations") {

  const roomId =
    name === "events"
      ? payload.venueId
      : payload.roomId;

  if (!roomId) {
    throw new Error("Please select an available room.");
  }

  const roomSnap = await getDoc(
    doc(db, "rooms", roomId)
  );

  if (
    !roomSnap.exists() ||
    String(roomSnap.data().status || "").toLowerCase() !== "available"
  ) {
    throw new Error(
      "That room is no longer available. Please select another room."
    );
  }
}

// ATTENDANCE EVENT VALIDATION
if (name === "attendance") {

  const selectedEvent = getById(
    "events",
    payload.eventId
  );

  if (
    !selectedEvent ||
    !["Approved", "Completed"].includes(selectedEvent.status)
  ) {
    throw new Error(
      "Select a valid approved or completed event."
    );
  }

  payload.organizationId =
    selectedEvent.organizationId || "";

  payload.attendanceDate =
    selectedEvent.eventDate || "";

  if (!payload.attendanceDate) {
    throw new Error(
      "The selected event has no scheduled date."
    );
  }

  const attendanceId =
    `${payload.eventId}_${payload.studentId}`;

  const duplicateRef = doc(
    db,
    "attendance",
    attendanceId
  );

  const duplicateSnap = await getDoc(duplicateRef);

  const legacyDuplicates = await getDocs(
  query(
    collection(db, "attendance"),
    where("eventId", "==", payload.eventId),
    where("studentId", "==", payload.studentId),
    where("organizationId", "==", payload.organizationId)
  )
);

  if (
    (duplicateSnap.exists() && duplicateSnap.id !== editingId) ||
    legacyDuplicates.docs.some(
      item => item.id !== editingId
    )
  ) {
    throw new Error(
      "Attendance has already been recorded for this student and event."
    );
  }

  if (!editingId) {
    editingId = attendanceId;
  }
}

    if (name === "users") {
      const existing = getById("users",editingId);

      if (!existing) {
        throw new Error("User record not found.");
      }

      delete payload.email;
      delete payload.role;
      delete payload.requestedRole;

      await updateDoc(
        doc(db,"users",editingId),
        {
          ...payload,
          updatedAt:serverTimestamp()
        }
      );
      await refreshData(["users"]);

    } else {

      if (name === "events") {
        if (isOfficer()) {
          payload.organizationId = currentUser.organizationId;

          if (editingId) {
            const existing = getById("events",editingId);

            if (
              existing?.organizationId !==
              currentUser.organizationId
            ) {
              throw new Error(
                "You can only edit your organization's events."
              );
            }
          }

          payload.status = "Pending";

        } else if (!editingId) {
          payload.status = "Pending";
        }
      }

      if (name === "reservations") {
        payload.requestedBy = currentUser.id;

        if (isOfficer()) {
          payload.status = "Pending";
        }

        if (!editingId) {
          payload.createdAt = serverTimestamp();
        }
      }

      if (
        name === "registrations" &&
        !isAdmin() &&
        !isOfficer()
      ) {
        throw new Error("Access denied.");
      }

      if (
        name === "attendance" &&
        !(isAdmin() || isOfficer() || isAdviser())
      ) {
        throw new Error("Access denied.");
      }

      const ref = editingId
  ? doc(db, name, editingId)
  : (
      name === "attendance"
        ? doc(
            db,
            "attendance",
            `${payload.eventId}_${payload.studentId}`
          )
        : doc(collection(db, name))
    );
      if (editingId) {
        await updateDoc(ref,{
          ...payload,
          updatedAt:serverTimestamp()
        });
      } else {
        await setDoc(ref,{
          ...payload,
          createdAt:serverTimestamp(),
          updatedAt:serverTimestamp()
        });
      }
    }

    closeModal();

    showToast("Record saved successfully.");

    await navigate(currentPage);

  } catch (error) {
    console.error(error);

    showToast(
      error.message || "Unable to save record."
    );
  }
}

/* DELETE RECORD */

window.deleteRecord = async (name,id) => {

  if (
  name === "attendance" &&
  !(isAdmin() || isOfficer() || isAdviser())
) {
  return showToast(
    "Students may only view attendance records."
  );
}

  if (!confirm("Are you sure you want to delete this record?")) {
    return;
  }

  if (name === "users" && !isAdmin()) {
    return showToast("Access denied.");
  }

  if (name === "users" && id === currentUser.id) {
    return showToast("You cannot delete your own account.");
  }

  if (
    name === "organizations" ||
    name === "rooms" ||
    name === "users"
  ) {
    if (!isAdmin()) {
      return showToast("Access denied.");
    }
  }

  if (name === "events" && !(isAdmin() || isOfficer())) {
    return showToast("Access denied.");
  }

  try {
    if (
      name === "events" &&
      isOfficer() &&
      getById(name,id)?.organizationId !== currentUser.organizationId
    ) {
      throw new Error(
        "You can only delete your organization's events."
      );
    }

    await deleteDoc(doc(db,name,id));

    showToast("Record deleted successfully.");

    await navigate(currentPage);

  } catch (error) {
    console.error(error);

    showToast(
      error.message || "Unable to delete record."
    );
  }
};

/* CLOSE MODAL */

window.closeModal = () => {
  $("modalOverlay").classList.add("hidden");
  $("modalBody").innerHTML = "";
  editingId = null;
};

/* =====================================
   ADMIN USER APPROVAL
===================================== */

window.approveRole = async uid => {
  if (!isAdmin()) {
    return showToast("Access denied.");
  }

  const profile = getById("users",uid);

  if (!profile?.requestedRole) {
    return showToast("No pending role request.");
  }

  const allowed = [
    "Organization Officer",
    "Organization Adviser"
  ];

  if (!allowed.includes(profile.requestedRole)) {
    return showToast("Invalid role request.");
  }

  const organizationId = prompt(
    "Enter the Firestore organization document ID to assign (leave blank if not assigning now):",
    profile.organizationId || ""
  );

  if (
    organizationId &&
    !getById("organizations",organizationId)
  ) {
    return showToast("Organization not found.");
  }

  try {
    await updateDoc(
      doc(db,"users",uid),
      {
        role:profile.requestedRole,
        status:"Active",
        organizationId:organizationId || "",
        requestedRole:null,
        approvedBy:currentUser.id,
        approvedAt:serverTimestamp(),
        updatedAt:serverTimestamp()
      }
    );

    await writeNotification(
      uid,
      "Role request approved",
      `Your ${profile.requestedRole} request was approved.`
    );

    showToast("Role request approved.");

    await navigate(currentPage);

  } catch (error) {
    console.error(error);

    showToast(
      "Unable to approve request. Check administrator permissions."
    );
  }
};

/* REJECT ROLE REQUEST */

window.rejectRole = async uid => {
  if (!isAdmin()) {
    return showToast("Access denied.");
  }

  try {
    await updateDoc(
      doc(db,"users",uid),
      {
        role:"Student",
        status:"Rejected",
        requestedRole:null,
        rejectedBy:currentUser.id,
        rejectedAt:serverTimestamp(),
        updatedAt:serverTimestamp()
      }
    );

    await writeNotification(
      uid,
      "Role request rejected",
      "Your requested role was not approved. Your account remains a Student account."
    );

    showToast("Role request rejected.");

    await navigate(currentPage);

  } catch (error) {
    console.error(error);
    showToast("Unable to reject request.");
  }
};

/* =====================================
   EVENT REGISTRATION
===================================== */

window.registerForEvent = async eventId => {

  if (currentUser?.role !== "Student") {
    return showToast("Only students can register.");
  }

const event = getById("events", eventId);
console.log("USER ORG:", currentUser.organizationId);
console.log("EVENT ORG:", event.organizationId);
console.log("EVENT:", event);
console.log("EVENT ID:", eventId);

if (!event) {

  console.error(
    "Event not found:",
    eventId
  );

  return showToast(
    "Event not found."
  );
}

  if (
  currentUser.organizationId &&
  event.organizationId !== currentUser.organizationId
) {
  return showToast(
    "You can only register for events of your own organization."
  );
}


  if (
    !event ||
    event.status !== "Approved" ||
    !event.eventDate ||
    event.eventDate < $now()
  ) {
    return showToast("This event is not available for registration.");
  }

  const registrationId = `${eventId}_${currentUser.id}`;
  const attendanceId = `${eventId}_${currentUser.id}`;

  const batch = writeBatch(db);

batch.set(
  doc(db, "attendance", attendanceId),
  {
    eventId,
    studentId: currentUser.id,
    organizationId: event.organizationId,
    attendanceDate: event.eventDate,
    status: "Registered",
    registrationTime: Date.now(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }
);

batch.set(
  doc(db, "registrations", registrationId),
  {
    eventId,
    studentId: currentUser.id,
    organizationId: event.organizationId,
    registrationDate: $now(),
    status: "Registered",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }
);

  try {

    await batch.commit();

    showToast(
      "Successfully registered and attendance recorded."
    );

    await navigate(currentPage);

  } catch (error) {

  console.error(
    "REGISTRATION ERROR"
  );

  console.error(
    "CODE:",
    error.code
  );

  console.error(
    "MESSAGE:",
    error.message
  );

  console.error(error);

  showToast(
    error.message ||
    error.code ||
    "Registration failed."
  );
}

};

/* CANCEL REGISTRATION */

window.cancelRegistration = async id => {

  const item =
  getById("registrations", id);

const registeredAt =
  item.createdAt?.toDate?.();

if (registeredAt) {

  const minutes =
    (Date.now() -
      registeredAt.getTime())
    / 60000;

  if (minutes > 5) {

    return showToast(
      "Registration can no longer be cancelled."
    );

  }
}

  if (item.studentId !== currentUser.id) {
    return showToast("Access denied.");
  }

  try {

    await updateDoc(
      doc(db,"registrations",id),
      {
        status:"Cancelled",
        updatedAt:serverTimestamp()
      }
    );

    await updateDoc(
      doc(
        db,
        "attendance",
        `${item.eventId}_${item.studentId}`
      ),
      {
        status:"Cancelled",
        updatedAt:serverTimestamp()
      }
    );

    showToast("Registration cancelled.");

    await navigate(currentPage);

  } catch(error) {

    console.error(error);

    showToast(
      "Unable to cancel registration."
    );
  }
};

/* =====================================
   EVENT AND RESERVATION APPROVAL
===================================== */

window.changeStatus = async (name,id,status) => {
  if (
    name === "events" &&
    !(isAdmin() || isAdviser())
  ) {
    return showToast(
      "Only administrators or assigned advisers can review events."
    );
  }

  if (name === "reservations" && !isAdmin()) {
    return showToast(
      "Only administrators can review reservations."
    );
  }

  const item = getById(name,id);

  if (!item) return;

  if (
    name === "events" &&
    isAdviser() &&
    item.organizationId !== currentUser.organizationId
  ) {
    return showToast("Access denied.");
  }

  try {
    if (
      name === "reservations" &&
      status === "Approved"
    ) {
      await approveReservationWithoutConflict(id,item);

    } else {
      await updateDoc(
        doc(db,name,id),
        {
          status,
          reviewedBy:currentUser.id,
          reviewedAt:serverTimestamp(),
          updatedAt:serverTimestamp()
        }
      );
    }

    if (item.requestedBy) {
      await writeNotification(
        item.requestedBy,
        "Reservation update",
        `Your reservation was ${status.toLowerCase()}.`
      );
    }

    showToast(
      `${name === "events" ? "Event" : "Reservation"} ${status.toLowerCase()}.`
    );

    await navigate(currentPage);

  } catch (error) {
    console.error(error);

    showToast(
      error.message || "Unable to update status."
    );
  }
};

/* RESERVATION CONFLICT CHECK */

async function approveReservationWithoutConflict(id,item) {
  const target = doc(db,"reservations",id);

  const q = query(
    collection(db,"reservations"),
    where("roomId","==",item.roomId),
    where("reservationDate","==",item.reservationDate),
    where("status","==","Approved")
  );

  await runTransaction(db,async tx => {
    const snap = await tx.get(q);

    const conflict = snap.docs.some(d => {
      if (d.id === id) return false;

      const other = d.data();

      return (
        item.startTime < other.endTime &&
        item.endTime > other.startTime
      );
    });

    if (conflict) {
      throw new Error(
        "This room is already reserved during the selected time."
      );
    }

    tx.update(
      target,
      {
        status:"Approved",
        reviewedBy:currentUser.id,
        reviewedAt:serverTimestamp(),
        updatedAt:serverTimestamp()
      }
    );
  });
}

/* =====================================
   SEARCH AND FILTER
===================================== */

window.filterTable = () => {
  const queryText =
    $("tableSearch")?.value.toLowerCase() || "";

  const status =
    $("statusFilter")?.value.toLowerCase() || "";

  document.querySelectorAll("#tableBody tr").forEach(row => {
    const text = row.textContent.toLowerCase();

    row.style.display =
      (!status || text.includes(status)) &&
      text.includes(queryText)
        ? ""
        : "none";
  });
};

/* =====================================
   PROFILE
===================================== */


async function renderProfile() {

  try {

    // Always retrieve the latest profile from Firestore.
    const profileSnap = await getDoc(
      doc(db, "users", currentUser.id)
    );

    if (!profileSnap.exists()) {
      throw new Error("User profile does not exist.");
    }

    const u = profileSnap.data();

    // Keep current user data synchronized.
    currentUser = {
      ...currentUser,
      ...u,
      id: auth.currentUser.uid,
      email: auth.currentUser.email || u.email
    };

    updateUserDisplay();

    const fullName = u.fullName || "User";
    const initial = fullName.charAt(0).toUpperCase();

    const photoURL =
      /^https?:\/\//i.test(u.photoURL || "")
        ? u.photoURL
        : "";

    const avatarContent = photoURL
      ? `<img src="${escapeHTML(photoURL)}"
              alt="Profile Picture"
              style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`
      : escapeHTML(initial);

    $("pageContent").innerHTML = `

      <div class="profile-grid">

        <div class="content-card profile-card">

          <div class="avatar profile-avatar">
            ${avatarContent}
          </div>

          <h3>${escapeHTML(fullName)}</h3>

          <p>${escapeHTML(u.role || "Student")}</p>

          <br>

          ${statusBadge(u.status)}

        </div>

        <div class="content-card">

          <h3>Personal Information</h3>

          ${profileRow("Full Name", fullName)}



          ${profileRow(
            "Email Address",
            currentUser.email
          )}

          ${profileRow(
            "Contact Number",
            u.contactNumber
          )}

          ${profileRow(
            "Course / Program",
            u.course || u.program
          )}

          ${profileRow(
            "Year Level",
            u.yearLevel
          )}

          ${profileRow(
            "Organization",
            u.organizationId
              ? organizationName(u.organizationId)
              : "Not assigned"
          )}

          ${profileRow(
            "Role",
            u.role
          )}

          ${profileRow(
            "Account Status",
            u.status
          )}

          
          <button
            class="add-btn"
            onclick="editProfile()"
            style="margin-top:15px">

            Edit Profile

          </button>

        </div>

      </div>

    `;

  } catch (error) {

    console.error(
      "PROFILE LOADING ERROR:",
      error.code,
      error.message
    );

    $("pageContent").innerHTML = `
      <div class="content-card">
        <div class="empty-state">
          Unable to load your profile.
          Please check your Firestore permissions.
        </div>
      </div>
    `;

  }
}

function profileRow(label,value) {
  return `
    <div class="detail-row">
      <span>${label}</span>
      <strong>${escapeHTML(value || "Not provided")}</strong>
    </div>
  `;
}

/* EDIT PROFILE */

window.editProfile = () => {
  $("modalTitle").textContent = "Edit My Profile";

  $("modalBody").innerHTML = `
    <form id="profileForm">

      <div class="form-group">
        <label>Full Name</label>

        <input
          name="fullName"
          value="${escapeHTML(currentUser.fullName)}"
          required>
      </div>

      <div class="form-group">
        <label>Contact Number</label>

        <input
          name="contactNumber"
          value="${escapeHTML(currentUser.contactNumber || "")}"
          required>
      </div>

      <div class="modal-actions">

        <button type="button"
          class="secondary-btn"
          onclick="closeModal()">
          Cancel
        </button>

        <button type="submit" class="primary-btn">
          Save Changes
        </button>

      </div>

    </form>
  `;

  $("modalOverlay").classList.remove("hidden");

  $("profileForm").addEventListener("submit",async e => {
    e.preventDefault();

    const form = Object.fromEntries(
      new FormData(e.target).entries()
    );

    try {
      await updateDoc(
        doc(db,"users",currentUser.id),
        {
          fullName:form.fullName.trim(),
          contactNumber:form.contactNumber.trim(),
          updatedAt:serverTimestamp()
        }
      );

      Object.assign(currentUser,form);

      updateUserDisplay();

      closeModal();

      renderProfile();

      showToast("Profile updated.");

    } catch (error) {
      console.error(error);
      showToast("Unable to update profile.");
    }
  });
};

/* =====================================
   REPORTS
===================================== */

function renderReports() {
  const ev = records("events");

  const stats = [
    ["Total Users",records("users").length],
    ["Organizations",records("organizations").length],
    ["Events",ev.length],
    ["Registrations",records("registrations").length]
  ];

  $("pageContent").innerHTML = `
    <div class="section-heading">

      <div>
        <h2>Campus Reports</h2>
        <p>Overview of campus activities and participation.</p>
      </div>

      <button class="add-btn"
        onclick="exportReport()">
        Export CSV
      </button>

    </div>

    <div class="stats-grid">
      ${stats.map(s => `
        <div class="stat-card">
          <p>${s[0]}</p>
          <h2>${s[1]}</h2>
        </div>
      `).join("")}
    </div>

    <div class="content-card">
      <h3>Event Summary</h3>

      ${
        ev.map(e => `
          <div class="detail-row">
            <span>${escapeHTML(e.title)}</span>
            ${statusBadge(e.status)}
          </div>
        `).join("") ||
        `<div class="empty-state">No event data available.</div>`
      }

    </div>
  `;
}

/* EXPORT REPORT */

window.exportReport = () => {
  const rows = [
    [
      "Event ID",
      "Title",
      "Date",
      "Status",
      "Organization",
      "Registrations",
      "Attendance"
    ],

    ...records("events").map(e => [
      e.id,
      e.title,
      e.eventDate,
      e.status,
      organizationName(e.organizationId),

      records("registrations").filter(r =>
        r.eventId === e.id &&
        r.status === "Registered"
      ).length,

      records("attendance").filter(a =>
        a.eventId === e.id
      ).length
    ])
  ];

  const csv = rows.map(row =>
    row.map(v =>
      `"${String(v ?? "").replace(/"/g,'""')}"`
    ).join(",")
  ).join("\n");

  const url = URL.createObjectURL(
    new Blob([csv],{type:"text/csv;charset=utf-8"})
  );

  const link = document.createElement("a");

  link.href = url;
  link.download = "campusflow-report.csv";

  link.click();

  URL.revokeObjectURL(url);

  showToast("Report exported.");
};

/* =====================================
   SETTINGS
===================================== */

function renderSettings() {
  $("pageContent").innerHTML = `
    <div class="section-heading">
      <div>
        <h2>System Settings</h2>
        <p>CampusFlow application information.</p>
      </div>
    </div>

    <div class="content-card">

      <h3>Application Information</h3>

      ${profileRow("System Name","CampusFlow")}

      ${profileRow(
        "Authentication",
        "Firebase Authentication"
      )}

      ${profileRow(
        "Database",
        "Cloud Firestore"
      )}

      ${profileRow(
        "Session Persistence",
        "Firebase browser persistence"
      )}

      <p style="font-size:11px;color:var(--muted);margin-top:15px">
        Administrative account provisioning is restricted to trusted server-side tools.
      </p>

    </div>
  `;
}

/* =====================================
   SIDEBAR
===================================== */

window.toggleSidebar = () => {
  $("sidebar").classList.toggle("open");
};

/* =====================================
   NOTIFICATIONS
===================================== */

window.openNotifications = async () => {
  try {
    const q = query(
      collection(db,"notifications"),
      where("userId","==",currentUser.id),
      orderBy("createdAt","desc"),
      limit(20)
    );

    const snap = await getDocs(q);

    const notes = snap.docs.map(d => d.data());

    alert(
      notes.length
        ? notes.map(n => `${n.title}\n${n.message}`).join("\n\n")
        : "You have no notifications."
    );

    const batch = writeBatch(db);

    snap.docs
      .filter(d => !d.data().read)
      .forEach(d => {
        batch.update(d.ref,{read:true});
      });

    if (snap.docs.length) {
      await batch.commit();
    }

  } catch (error) {
    console.error(error);
    showToast("Unable to load notifications.");
  }
};

function closeModalFallback() {
  $("modalOverlay").classList.add("hidden");
}

document.addEventListener("DOMContentLoaded", () => {

    const profileMenu =
        document.querySelector(".profile-menu");

    const profileDropdown =
        document.querySelector(".profile-dropdown");

    if (profileMenu && profileDropdown) {

        profileMenu.addEventListener("click", (e) => {

            e.stopPropagation();

            profileDropdown.classList.toggle("open");

        });

        document.addEventListener("click", () => {

            profileDropdown.classList.remove("open");

        });

    }

});
/* =====================================
   RESERVATION HELPER
===================================== */

window.addReservation = async reservation => reservation;
