
/* =========================================
   FACEATTEND - COMPLETE SCRIPT
========================================= */

// SUPABASE CONFIGURATION
const SUPABASE_URL = "https://adfjjwtshetncuopfdft.supabase.co";

const SUPABASE_ANON_KEY = "sb_publishable_ouXyghbDxC_TibTkzF_OnA_W9RLGzve";

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY
);

let currentUser = null;
let currentStudent = null;
let cameraStream = null;
let countdownTimer = null;

const byId = id => document.getElementById(id);
const value = id => byId(id)?.value?.trim() || "";

function message(id, text) {
  if (byId(id)) byId(id).textContent = text;
}

function safe(text) {
  return String(text ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;",
    '"': "&quot;", "'": "&#39;"
  })[c]);
}

function showPage(id) {
  document.querySelectorAll("main section, .page").forEach(p => {
    p.hidden = true;
  });
  if (byId(id)) byId(id).hidden = false;
}

function reportError(error) {
  alert(error?.message || "Something went wrong.");
}

// =========================================
// REGISTRATION
// =========================================

byId("registerForm")?.addEventListener("submit", async e => {
  e.preventDefault();

  if (!byId("consent")?.checked) {
    message("registerMessage", "Please accept the consent.");
    return;
  }

  const profile = {
    full_name: value("fullname"),
    matric_number: value("matric"),
    department: value("department"),
    level: value("level")
  };

  const email = value("email");
  const password = value("password");

  if (Object.values(profile).some(x => !x) || !email || !password) {
    message("registerMessage", "Complete all fields.");
    return;
  }

  message("registerMessage", "Creating account...");

  const { data, error } = await supabaseClient.auth.signUp({
    email,
    password,
    options: { data: profile }
  });

  if (error) return message("registerMessage", error.message);

  if (data.session) {
    const { error: profileError } = await supabaseClient
      .from("students")
      .insert({
        user_id: data.user.id,
        ...profile,
        approval_status: "pending"
      });

    if (profileError) {
      return message("registerMessage", profileError.message);
    }
  }

  message(
    "registerMessage",
    data.session
      ? "Registration successful. Awaiting admin approval."
      : "Check your email to confirm your account."
  );
});

// =========================================
// LOGIN
// =========================================

byId("loginForm")?.addEventListener("submit", async e => {
  e.preventDefault();

  message("loginMessage", "Logging in...");

  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email: value("loginEmail"),
    password: value("loginPassword")
  });

  if (error) return message("loginMessage", error.message);

  currentUser = data.user;
  await loadDashboard();
});

// =========================================
// DASHBOARD
// =========================================

async function loadDashboard() {
  if (byId("logoutBtn")) byId("logoutBtn").hidden = false;

  const { data: admin, error: adminError } = await supabaseClient
    .from("admin_users")
    .select("role")
    .eq("user_id", currentUser.id)
    .maybeSingle();

  if (adminError) return reportError(adminError);

  if (admin) {
    showPage("adminPortal");
    await Promise.all([
      loadStudents(),
      loadCourses(),
      loadLocations(),
      loadRecipients()
    ]);
    return;
  }

  const { data, error } = await supabaseClient
    .from("students")
    .select("*")
    .eq("user_id", currentUser.id)
    .maybeSingle();

  if (error) return reportError(error);
  if (!data) return alert("Student profile not found.");

  currentStudent = data;
  showPage("studentPortal");

  message("studentName", data.full_name);
  message("studentMatric", data.matric_number);
  message("studentDepartment", data.department);
  message("studentLevel", data.level);
  message("studentStatus", data.approval_status);

  if (data.approval_status === "approved") {
    await loadSessions();
  } else {
    message("attendanceSessions", "Your account is awaiting admin approval.");
  }
}

// =========================================
// ADMIN - STUDENTS
// =========================================

async function loadStudents() {
  const { data, error } = await supabaseClient
    .from("students")
    .select("id,full_name,matric_number,department,level,approval_status")
    .order("created_at", { ascending: false });

  if (error) return reportError(error);

  message("totalStudents", data.length);
  message("pendingStudents",
    data.filter(s => s.approval_status === "pending").length
  );

  byId("studentList").innerHTML = data.map(s => `
    <div class="student-card">
      <b>${safe(s.full_name)}</b><br>
      Matric: ${safe(s.matric_number)}<br>
      Department: ${safe(s.department)}<br>
      Level: ${safe(s.level)}<br>
      Status: ${safe(s.approval_status)}<br>
      <button onclick="changeStudentStatus('${s.id}','approved')">Approve</button>
      <button onclick="changeStudentStatus('${s.id}','rejected')">Reject</button>
    </div>
  `).join("");
}

async function changeStudentStatus(id, status) {
  const { error } = await supabaseClient.rpc(
    "admin_update_student_status",
    { student_id: id, new_status: status }
  );

  if (error) return reportError(error);

  await loadStudents();
}

// =========================================
// ADMIN - COURSES
// =========================================

byId("courseForm")?.addEventListener("submit", async e => {
  e.preventDefault();

  const { error } = await supabaseClient
    .from("courses")
    .insert({
      course_code: value("courseCode"),
      course_title: value("courseTitle")
    });

  if (error) return reportError(error);

  byId("courseForm").reset();
  await loadCourses();
  alert("Course added successfully.");
});

async function loadCourses() {
  const { data, error } = await supabaseClient
    .from("courses")
    .select("id,course_code,course_title")
    .order("course_code");

  if (error) return reportError(error);

  byId("sessionCourse").innerHTML = data.map(c => `
    <option value="${c.id}">
      ${safe(c.course_code)} - ${safe(c.course_title)}
    </option>
  `).join("");
}

// =========================================
// ADMIN - LOCATIONS
// =========================================

async function loadLocations() {
  const { data, error } = await supabaseClient
    .from("attendance_locations")
    .select("id,name,latitude,longitude,radius_metres")
    .order("name");

  if (error) return reportError(error);

  byId("sessionLocation").innerHTML = data.map(l => `
    <option value="${l.id}">
      ${safe(l.name)} (${l.radius_metres}m)
    </option>
  `).join("");
}

// =========================================
// OPEN ATTENDANCE SESSION
// =========================================

byId("sessionForm")?.addEventListener("submit", async e => {
  e.preventDefault();

  if (!value("sessionCourse") || !value("sessionLocation")) {
    alert("Select a course and location.");
    return;
  }

  const { error } = await supabaseClient
    .from("attendance_sessions")
    .insert({
      course_id: value("sessionCourse"),
      location_id: value("sessionLocation"),
      created_by: currentUser.id,
      is_open: true,
      expires_at: new Date(Date.now() + 7200000).toISOString()
    });

  if (error) return reportError(error);

  byId("sessionForm").reset();
  alert("Attendance opened for 2 hours.");
});

// =========================================
// STUDENT - ATTENDANCE SESSIONS
// =========================================

async function loadSessions() {
  const { data, error } = await supabaseClient
    .from("attendance_sessions")
    .select(`
      id,location_id,expires_at,is_open,
      courses(course_code,course_title),
      attendance_locations(name)
    `)
    .eq("is_open", true)
    .gt("expires_at", new Date().toISOString());

  if (error) return reportError(error);

  byId("attendanceSessions").innerHTML = data.map(s => `
    <div class="session-card">
      <b>${safe(s.courses?.course_code)}</b><br>
      ${safe(s.courses?.course_title)}<br>
      Location: ${safe(s.attendance_locations?.name)}<br>
      Time remaining:
      <strong class="countdown" data-expiry="${safe(s.expires_at)}">
        Calculating...
      </strong><br>
      <button onclick="checkGPS('${s.location_id}')">
        Verify Location
      </button>
    </div>
  `).join("") || "No open attendance sessions.";

  if (countdownTimer) clearInterval(countdownTimer);

  updateCountdowns();
  countdownTimer = setInterval(updateCountdowns, 1000);
}

function updateCountdowns() {
  document.querySelectorAll(".countdown").forEach(el => {
    const remaining = new Date(el.dataset.expiry).getTime() - Date.now();

    if (remaining <= 0) {
      el.textContent = "EXPIRED";
      el.style.color = "red";
      return;
    }

    const h = Math.floor(remaining / 3600000);
    const m = Math.floor((remaining % 3600000) / 60000);
    const s = Math.floor((remaining % 60000) / 1000);

    el.textContent =
      `${String(h).padStart(2, "0")}:` +
      `${String(m).padStart(2, "0")}:` +
      `${String(s).padStart(2, "0")}`;
  });
}

// =========================================
// GPS VERIFICATION
// =========================================

function calculateDistance(lat1, lon1, lat2, lon2) {
  const r = 6371000;
  const rad = n => n * Math.PI / 180;

  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) *
    Math.sin(rad(lon2 - lon1) / 2) ** 2;

  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function checkGPS(locationId) {
  if (!navigator.geolocation) {
    alert("GPS is not supported.");
    return;
  }

  const { data: location, error } = await supabaseClient
    .from("attendance_locations")
    .select("name,latitude,longitude,radius_metres")
    .eq("id", locationId)
    .single();

  if (error) return reportError(error);

  navigator.geolocation.getCurrentPosition(position => {
    const distance = calculateDistance(
      position.coords.latitude,
      position.coords.longitude,
      location.latitude,
      location.longitude
    );

    if (distance <= location.radius_metres) {
      alert(`Location verified: ${location.name}. Attendance submission is not connected yet.`);
    } else {
      alert(`You are outside the allowed area for ${location.name}.`);
    }
  }, () => alert("Allow location permission and try again."), {
    enableHighAccuracy: true,
    timeout: 15000
  });
}

// =========================================
// CAMERA PREVIEW
// =========================================

byId("faceButton")?.addEventListener("click", async () => {
  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Camera unavailable. Use HTTPS.");
    }

    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: false
    });

    byId("camera").srcObject = cameraStream;
    await byId("camera").play();

    message("faceMessage", "Camera started. Facial recognition is not connected yet.");
  } catch (error) {
    message("faceMessage", error.message);
  }
});

// =========================================
// REPORT RECIPIENTS
// =========================================

byId("recipientForm")?.addEventListener("submit", async e => {
  e.preventDefault();

  const role = value("recipientRole");
  const email = value("recipientEmail");

  if (!role || !email) {
    alert("Enter recipient role and email.");
    return;
  }

  const { error } = await supabaseClient
    .from("attendance_report_recipients")
    .insert({
      recipient_role: role,
      recipient_email: email
    });

  if (error) return reportError(error);

  byId("recipientForm").reset();
  await loadRecipients();
  alert("Recipient saved.");
});

async function loadRecipients() {
  const { data, error } = await supabaseClient
    .from("attendance_report_recipients")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) return reportError(error);

  byId("recipientList").innerHTML = data.map(r => `
    <p>${safe(r.recipient_role)} - ${safe(r.recipient_email)}</p>
  `).join("");
}

// =========================================
// LOGOUT
// =========================================

byId("logoutBtn")?.addEventListener("click", async () => {
  if (cameraStream) {
    cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
  }

  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }

  const { error } = await supabaseClient.auth.signOut();

  if (error) return reportError(error);

  currentUser = null;
  currentStudent = null;

  byId("logoutBtn").hidden = true;
  showPage("welcome");
});

// =========================================
// RESTORE LOGIN
// =========================================

(async () => {
  const { data, error } = await supabaseClient.auth.getSession();

  if (error) return reportError(error);

  if (data.session) {
    currentUser = data.session.user;
    await loadDashboard();
  }
})();
