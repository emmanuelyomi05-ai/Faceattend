/* =========================================================
   MECHATRONICS ONLINE ATTENDANCE SYSTEM
   Complete replacement script.js

   IMPORTANT:
   - Camera preview and voice guidance are not facial recognition.
   - Genuine face matching requires a secure HTTPS backend endpoint.
   - Configure window.MECHA_FACE_ENROLL_ENDPOINT and
     window.MECHA_FACE_VERIFY_ENDPOINT before enabling biometric use.
   - The backend must authenticate the signed-in Supabase user,
     verify consent, protect biometric templates, and return a
     trusted verification result. Never trust a browser-only match.
========================================================= */

"use strict";

/* =========================
   1. SUPABASE CONFIGURATION
========================= */

const SUPABASE_URL = "https://adfjjwtshetncuopfdft.supabase.co";
const SUPABASE_ANON_KEY =
  "sb_publishable_ouXyghbDxC_TibTkzF_OnA_W9RLGzve";

if (!window.supabase?.createClient) {
  throw new Error("Supabase library is missing. Check the Supabase script in index.html.");
}

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  {
    auth: {
      persistSession: true,
      storage: window.sessionStorage,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  }
);

/* Set these on window before script.js loads when a real
   server-side face verification provider has been configured. */
const FACE_ENROLL_ENDPOINT =
  window.MECHA_FACE_ENROLL_ENDPOINT || "";

const FACE_VERIFY_ENDPOINT =
  window.MECHA_FACE_VERIFY_ENDPOINT || "";

/* =========================
   2. APPLICATION STATE
========================= */

let currentUser = null;
let currentStudent = null;
let currentAdmin = false;

let cameraStream = null;
let registerCameraStream = null;
let faceEnrollmentStream = null;
let countdownTimer = null;

let voiceEnabled = true;
let lastVoiceMessage = "";
let faceVerifiedForCurrentSession = false;

const $ = id => document.getElementById(id);
const value = id => $(id)?.value?.trim() || "";

function setText(id, text) {
  const element = $(id);
  if (element) element.textContent = text ?? "";
}

function setHTML(id, html) {
  const element = $(id);
  if (element) element.innerHTML = html;
}

function showMessage(id, message, type = "info") {
  const element = $(id);
  if (!element) return;

  element.textContent = message;
  element.className = "message " + type;
}

function showSuccess(message) {
  const box = document.createElement("div");
  box.className = "app-notification success";
  box.textContent = message;
  document.body.appendChild(box);
  window.setTimeout(() => box.remove(), 3500);
}

function reportError(error, target = null) {
  console.error("Mechatronics attendance error:", error);
  const message = error?.message || "Something went wrong. Please try again.";

  if (target) showMessage(target, message, "error");
  else alert(message);
}

function escapeHTML(input) {
  return String(input ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function safeDate(input) {
  const date = new Date(input);
  return Number.isNaN(date.getTime()) ? "Not available" : date.toLocaleString();
}

function requireAdmin() {
  if (!currentUser || !currentAdmin) {
    throw new Error("Administrator access is required.");
  }
}

function requireApprovedStudent() {
  if (!currentUser || !currentStudent) {
    throw new Error("Please log in with your student account.");
  }
  if (currentStudent.approval_status !== "approved") {
    throw new Error("Only approved students can use attendance.");
  }
}

/* =========================
   3. VOICE GUIDANCE
========================= */

function speak(message, force = false) {
  if (!("speechSynthesis" in window) || (!voiceEnabled && !force)) return;

  const text = String(message || "").trim();
  if (!text) return;

  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-NG";
  utterance.rate = 0.92;
  utterance.pitch = 1;
  utterance.volume = 1;

  lastVoiceMessage = text;
  window.speechSynthesis.speak(utterance);
}

function stopVoice() {
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

function updateVoiceButton() {
  const button = $("voiceToggle");
  const icon = $("voiceIcon");

  if (button) {
    button.setAttribute("aria-pressed", String(voiceEnabled));
    button.title = voiceEnabled ? "Turn voice guidance off" : "Turn voice guidance on";
    button.textContent = voiceEnabled ? "Voice: ON" : "Voice: OFF";
  }
  if (icon) icon.textContent = voiceEnabled ? "🔊" : "🔇";
}

function toggleVoice() {
  voiceEnabled = !voiceEnabled;
  updateVoiceButton();

  if (voiceEnabled) speak("Voice guidance is now on.", true);
  else stopVoice();
}

/* =========================
   4. LOADING AND NAVIGATION
========================= */

function showLoading(message = "Please wait...") {
  const overlay = $("loadingOverlay");
  if (!overlay) return;

  setText("loadingText", message);
  overlay.classList.add("active");
  overlay.setAttribute("aria-hidden", "false");
}

function hideLoading() {
  const overlay = $("loadingOverlay");
  if (!overlay) return;

  overlay.classList.remove("active");
  overlay.setAttribute("aria-hidden", "true");
}

async function withLoading(message, action) {
  showLoading(message);
  try {
    return await action();
  } finally {
    hideLoading();
  }
}

function showPage(id) {
  document.querySelectorAll("main section").forEach(section => {
    section.hidden = true;
  });

  const page = $(id);
  if (page) {
    page.hidden = false;
    page.scrollIntoView?.({ behavior: "smooth", block: "start" });
  } else {
    console.warn("Page section not found:", id);
  }

  const menu = $("mobileMenu");
  if (menu) menu.classList.remove("active");
}

function showAdminSection(pageId) {
  document.querySelectorAll(".admin-page").forEach(page => {
    page.hidden = true;
  });
if (pageId === "faceReviewsPage") {
  loadFaceVerifications();
}
  const selected = $(pageId);
  if (selected) selected.hidden = false;

  const loaders = {
    sessionsPage: loadAdminSessions,
    adminsPage: loadAdminUsers,
    studentsPage: loadStudents,
    coursesPage: loadCourses,
    locationsPage: loadLocations,
    recipientsPage: loadRecipients,
    recordsPage: loadAttendanceRecords
  };

  if (loaders[pageId]) {
    loaders[pageId]().catch(error => reportError(error));
  }
}

/* =========================
   5. PROFILE AND AUTH
========================= */

async function getStudentProfile(userId) {
  const { data, error } = await supabaseClient
    .from("students")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;
  return data;
}
async function handleRegistration(event) {
  event.preventDefault();

  const button = $("registerForm")?.querySelector('button[type="submit"]');

  if (button) button.disabled = true;

  try {
    const profile = {
      full_name: value("fullname"),
      matric_number: value("matric"),
      department: value("department"),
      level: value("level")
    };

    const email = value("email");
    const password = $("password")?.value || "";

    if (Object.values(profile).some(item => !item)) {
      throw new Error("Complete all student profile fields.");
    }
    if (!email) throw new Error("Enter your email address.");
    if (password.length < 8) {
      throw new Error("Password must contain at least 8 characters.");
    }
    if (!$("consent")?.checked) {
      throw new Error("Please accept the registration terms.");
    }

    showMessage("registerMessage", "Creating your student account...");

    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password,
      options: { data: profile }
    });

    if (error) throw error;

    /* Insert only when Supabase immediately returns a session.
       If email confirmation is enabled, a database trigger should
       create the student profile after confirmation. */
    if (data.session && data.user) {
      const { error: insertError } = await supabaseClient
        .from("students")
        .upsert({
          user_id: data.user.id,
          id: data.user.id,
          ...profile,
          approval_status: "pending"
        }, { onConflict: "user_id" });

      if (insertError) throw insertError;
    }

    showMessage(
      "registerMessage",
      data.session
        ? "Registration successful. Your profile is awaiting administrator approval."
        : "Account created. Check your email to confirm your account. Your student profile must be created by the configured database signup trigger.",
      "success"
    );

    $("registerForm")?.reset();
    speak("Your account has been created. Please check your email if confirmation is required.");
  } catch (error) {
    reportError(error, "registerMessage");
  } finally {
    if (button) button.disabled = false;
  }
}

async function handleLogin(event) {
  event.preventDefault();

  const button = $("loginForm")?.querySelector('button[type="submit"]');
  if (button) button.disabled = true;

  try {
    showMessage("loginMessage", "Checking your login details...");

    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email: value("loginEmail"),
      password: $("loginPassword")?.value || ""
    });

    if (error) throw error;

    currentUser = data.user;
    faceVerifiedForCurrentSession = false;

    $("loginForm")?.reset();
    await loadDashboard();
  } catch (error) {
    reportError(error, "loginMessage");
  } finally {
    if (button) button.disabled = false;
  }
}

async function loadDashboard() {
  if (!currentUser) return;

  if ($("logoutBtn")) $("logoutBtn").hidden = false;

  try {
    const { data: admin, error: adminError } = await supabaseClient
      .from("admin_users")
      .select("role")
      .eq("user_id", currentUser.id)
      .maybeSingle();

    if (adminError) throw adminError;

    if (admin) {
      currentAdmin = true;
      currentStudent = null;
      showPage("adminPortal");
      await refreshAdminDashboard();
      speak("Administrator portal loaded.");
      return;
    }

    currentAdmin = false;
    const student = await getStudentProfile(currentUser.id);

    if (!student) {
      throw new Error("Student profile not found. Contact the administrator.");
    }

    currentStudent = student;

    setText("studentName", student.full_name);
    setText("studentMatric", student.matric_number);
    setText("studentDepartment", student.department);
    setText("studentLevel", student.level);
    setText("studentStatus", student.approval_status || "pending");

    showPage("studentPortal");

    if (student.approval_status === "approved") {
      await loadSessions();
      speak("Welcome to the Mechatronics attendance portal. You are approved.");
    } else if (student.approval_status === "pending") {
      setText("attendanceSessions", "Your application is awaiting administrator approval.");
      speak("Your student profile is awaiting administrator approval.");
    } else {
      setText("attendanceSessions", "Your application was rejected. Contact the administrator.");
      speak("Your application was not approved. Please contact the administrator.");
    }
  } catch (error) {
    reportError(error);
  }
}

/* =========================
   6. STUDENT ADMINISTRATION
========================= */

async function loadStudents() {
  requireAdmin();

  const box = $("studentList");
  if (box) box.textContent = "Loading students...";

  const { data, error } = await supabaseClient
    .from("students")
    .select("id,full_name,matric_number,department,level,approval_status")
    .order("created_at", { ascending: false });

  if (error) throw error;

  setText("totalStudents", data.length);
  setText("pendingStudents", data.filter(s => s.approval_status === "pending").length);

  if (box) {
    box.innerHTML = data.map(student => `
      <div class="item-card">
        <h3>${escapeHTML(student.full_name)}</h3>
        <p>Matric: ${escapeHTML(student.matric_number)}</p>
        <p>Department: ${escapeHTML(student.department)}</p>
        <p>Level: ${escapeHTML(student.level)}</p>
        <p>Status: ${escapeHTML(student.approval_status)}</p>
        <button class="success" onclick="changeStudentStatus('${student.id}','approved')">Approve</button>
        <button class="danger" onclick="changeStudentStatus('${student.id}','rejected')">Reject</button>
        <button class="secondary" onclick="deleteStudent('${student.id}')">Delete Profile</button>
      </div>
    `).join("") || "No students found.";
  }
}

async function changeStudentStatus(id, status) {
  requireAdmin();

  if (!["approved", "rejected"].includes(status)) {
    throw new Error("Invalid student status.");
  }
  if (!confirm(`Are you sure you want to ${status} this student?`)) return;

  try {
    const { error } = await supabaseClient.rpc("admin_update_student_status", {
      student_id: id,
      new_status: status
    });
    if (error) throw error;

    await loadStudents();
    showSuccess("Student status updated.");
  } catch (error) {
    reportError(error);
  }
}

async function deleteStudent(id) {
  requireAdmin();
  if (!confirm("Delete this student profile? This does not necessarily delete the authentication account.")) return;

  try {
    const { error } = await supabaseClient
      .from("students")
      .delete()
      .eq("id", id);

    if (error) throw error;
    await loadStudents();
    showSuccess("Student profile deleted.");
  } catch (error) {
    reportError(error);
  }
}

/* =========================
   7. COURSES
========================= */

async function loadCourses() {
  requireAdmin();

  const { data, error } = await supabaseClient
    .from("courses")
    .select("id,course_code,course_title")
    .order("course_code");

  if (error) throw error;

  const select = $("sessionCourse");
  if (select) {
    select.innerHTML = '<option value="">Select Course</option>' +
      data.map(course => `<option value="${course.id}">${escapeHTML(course.course_code)} - ${escapeHTML(course.course_title)}</option>`).join("");
  }

  const list = $("courseList");
  if (list) {
    list.innerHTML = data.map(course => `
      <div class="item-card">
        <strong>${escapeHTML(course.course_code)}</strong>
        <p>${escapeHTML(course.course_title)}</p>
      </div>
    `).join("") || "No courses added.";
  }
}

async function handleCourseSubmit(event) {
  event.preventDefault();
  try {
    requireAdmin();

    const courseCode = value("courseCode").toUpperCase();
    const courseTitle = value("courseTitle");
    if (!courseCode || !courseTitle) throw new Error("Enter the course code and title.");

    const { error } = await supabaseClient.from("courses").insert({
      course_code: courseCode,
      course_title: courseTitle
    });
    if (error) throw error;

    $("courseForm")?.reset();
    await loadCourses();
    showSuccess("Course added successfully.");
  } catch (error) {
    reportError(error);
  }
}

/* =========================
   8. ATTENDANCE LOCATIONS
========================= */

async function loadLocations() {
  requireAdmin();

  const { data, error } = await supabaseClient
    .from("attendance_locations")
    .select("id,name,latitude,longitude,radius_metres")
    .order("name");

  if (error) throw error;

  const select = $("sessionLocation");
  if (select) {
    select.innerHTML = '<option value="">Select Location</option>' +
      data.map(location => `<option value="${location.id}">${escapeHTML(location.name)} (${location.radius_metres}m)</option>`).join("");
  }

  const list = $("locationList");
  if (list) {
    list.innerHTML = data.map(location => `
      <div class="item-card">
        <strong>${escapeHTML(location.name)}</strong>
        <p>Latitude: ${Number(location.latitude)}</p>
        <p>Longitude: ${Number(location.longitude)}</p>
        <p>Radius: ${Number(location.radius_metres)} metres</p>
        <button class="danger" onclick="deleteLocation('${location.id}')">Delete Location</button>
      </div>
    `).join("") || "No locations added.";
  }
}
async function handleLocationSubmit(event) {
  event.preventDefault();

  try {
    requireAdmin();

    const latitude = Number(value("latitude"));
    const longitude = Number(value("longitude"));
    const radius = Number(value("radius"));
    const name = value("locationName");

    if (!name || !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
        !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
        !Number.isInteger(radius) || radius <= 0) {
      throw new Error("Enter a valid name, latitude, longitude and positive whole-number radius.");
    }

    const { error } = await supabaseClient.from("attendance_locations").insert({
      name, latitude, longitude, radius_metres: radius
    });
    if (error) throw error;

    $("locationForm")?.reset();
    await loadLocations();
    showSuccess("Location added successfully.");
  } catch (error) {
    reportError(error);
  }
}

async function deleteLocation(id) {
  try {
    requireAdmin();

    const { count, error: usageError } = await supabaseClient
      .from("attendance_sessions")
      .select("id", { count: "exact", head: true })
      .eq("location_id", id);

    if (usageError) throw usageError;

    if (count > 0) {
      alert(`This location is linked to ${count} attendance session(s). Keep it to preserve attendance history.`);
      return;
    }

    if (!confirm("Delete this location?")) return;

    const { error } = await supabaseClient
      .from("attendance_locations")
      .delete()
      .eq("id", id);

    if (error) throw error;
    await loadLocations();
    showSuccess("Location deleted.");
  } catch (error) {
    reportError(error);
  }
}

/* =========================
   9. REPORT RECIPIENTS
========================= */

/* The known table schema includes recipient_role and email.
   recipient_name is deliberately not selected or inserted because
   it was previously reported as missing from the database. */

async function loadRecipients() {
  requireAdmin();

  const list = $("recipientList");
  if (list) list.textContent = "Loading recipients...";

  try {
    const { data, error } = await supabaseClient
      .from("attendance_report_recipients")
      .select("id,recipient_role,email,created_at")
      .order("created_at", { ascending: false });

    if (error) throw error;

    if (list) {
      list.innerHTML = data.map(recipient => `
        <div class="item-card">
          <strong>${escapeHTML(recipient.recipient_role)}</strong>
          <p>Email: ${escapeHTML(recipient.email || "Not provided")}</p>
          <button class="danger" onclick="deleteRecipient('${recipient.id}')">Remove Recipient</button>
        </div>
      `).join("") || "No report recipients added.";
    }
  } catch (error) {
    if (list) list.textContent = "Unable to load recipients.";
    throw error;
  }
}

async function handleRecipientSubmit(event) {
  event.preventDefault();

  try {
    requireAdmin();

    const recipientRole = value("recipientRole") || value("recipientName");
    const email = value("recipientEmail");

    if (!recipientRole) throw new Error("Enter the recipient's role, for example Class Governor.");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("Enter a valid email address.");
    }

    const recipient = { recipient_role: recipientRole };
    if (email) recipient.email = email;

    const { error } = await supabaseClient
      .from("attendance_report_recipients")
      .insert(recipient);

    if (error) throw error;

    $("recipientForm")?.reset();
    showMessage("recipientMessage", "Recipient added successfully.", "success");
    await loadRecipients();
    showSuccess("Report recipient added.");
  } catch (error) {
    reportError(error, "recipientMessage");
  }
}

async function deleteRecipient(id) {
  try {
    requireAdmin();
    if (!confirm("Remove this report recipient?")) return;

    const { error } = await supabaseClient
      .from("attendance_report_recipients")
      .delete()
      .eq("id", id);

    if (error) throw error;
    await loadRecipients();
    showSuccess("Recipient removed.");
  } catch (error) {
    reportError(error);
  }
}

/* =========================
   10. ATTENDANCE SESSION ADMIN
========================= */

async function handleSessionSubmit(event) {
  event.preventDefault();

  try {
    requireAdmin();

    const courseId = value("sessionCourse");
    const locationId = value("sessionLocation");
    if (!courseId || !locationId) throw new Error("Select a course and attendance location.");

    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

    const { error } = await supabaseClient
      .from("attendance_sessions")
      .insert({
        course_id: courseId,
        location_id: locationId,
        created_by: currentUser.id,
        is_open: true,
        expires_at: expiresAt
      });

    if (error) throw error;

    $("sessionForm")?.reset();
    showSuccess("Attendance opened for two hours.");
    await loadAdminSessions();
  } catch (error) {
    reportError(error);
  }
}

async function loadAdminSessions() {
  if (!currentAdmin) return;

  const box = $("adminSessions");
  if (box) box.textContent = "Loading sessions...";

  try {
    const { data, error } = await supabaseClient
      .from("attendance_sessions")
      .select(`
        id,is_open,expires_at,closed_at,
        courses(course_code),
        attendance_locations(name)
      `)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) throw error;

    if (box) {
      box.innerHTML = data.map(session => {
        const active = session.is_open && new Date(session.expires_at) > new Date();
        return `
          <div class="item-card">
            <strong>${escapeHTML(session.courses?.course_code)}</strong>
            <p>Location: ${escapeHTML(session.attendance_locations?.name)}</p>
            <p>Status: ${active ? "OPEN" : "CLOSED"}</p>
            <p>Expires: ${escapeHTML(safeDate(session.expires_at))}</p>
            ${active ? `<button class="danger" onclick="stopAttendance('${session.id}')">Stop Attendance Now</button>` : ""}
          </div>
        `;
      }).join("") || "No sessions found.";
    }
  } catch (error) {
    if (box) box.textContent = "Unable to load sessions.";
    throw error;
  }
}

async function stopAttendance(sessionId) {
  try {
    requireAdmin();
    if (!confirm("Stop this attendance session immediately?")) return;

    await withLoading("Stopping attendance...", async () => {
      const { error } = await supabaseClient
        .from("attendance_sessions")
        .update({ is_open: false, closed_at: new Date().toISOString() })
        .eq("id", sessionId)
        .eq("is_open", true);

      if (error) throw error;
    });

    showSuccess("Attendance session stopped.");
    await Promise.all([loadAdminSessions(), loadSessions()]);
  } catch (error) {
    reportError(error);
  }
}

/* =========================
   11. GPS DISTANCE AND SESSIONS
========================= */

function calculateDistance(lat1, lon1, lat2, lon2) {
  const earthRadius = 6371000;
  const radians = degrees => degrees * Math.PI / 180;
  const dLat = radians(lat2 - lat1);
  const dLon = radians(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(lat1)) *
    Math.cos(radians(lat2)) *
    Math.sin(dLon / 2) ** 2;

  return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getCurrentPosition() {
  if (!navigator.geolocation) {
    return Promise.reject(new Error("GPS is unavailable on this device."));
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, error => {
      const messages = {
        1: "Location permission was denied. Allow location access in your browser.",
        2: "Your location could not be determined. Check GPS and try again.",
        3: "GPS request timed out. Move to an open area and try again."
      };
      reject(new Error(messages[error.code] || "Unable to get your location."));
    }, {
      enableHighAccuracy: true,
      timeout: 25000,
      maximumAge: 0
    });
  });
}

async function loadSessions() {
  requireApprovedStudent();

  const box = $("attendanceSessions");
  if (box) box.textContent = "Loading open attendance sessions...";

  const { data, error } = await supabaseClient
    .from("attendance_sessions")
    .select(`
      id,location_id,expires_at,is_open,
      courses(course_code,course_title),
      attendance_locations(name)
    `)
    .eq("is_open", true)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });

  if (error) throw error;

  if (box) {
    box.innerHTML = data.map(session => `
      <div class="item-card">
        <h3>${escapeHTML(session.courses?.course_code)}</h3>
        <p>${escapeHTML(session.courses?.course_title)}</p>
        <p>Location: ${escapeHTML(session.attendance_locations?.name)}</p>
        <p>Time remaining:</p>
        <strong class="countdown" data-expiry="${escapeHTML(session.expires_at)}">Calculating...</strong>
        <button onclick="checkGPS('${session.id}')">Verify Location and Record Attendance</button>
      </div>
    `).join("") || "No open attendance sessions.";
  }

    if (countdownTimer) clearInterval(countdownTimer);
  updateCountdowns();
  countdownTimer = window.setInterval(updateCountdowns, 1000);
}
function updateCountdowns() {
  document.querySelectorAll(".countdown").forEach(element => {
    const expiry = new Date(element.dataset.expiry).getTime();
    const remaining = expiry - Date.now();

    if (!Number.isFinite(expiry) || remaining <= 0) {
      element.textContent = "EXPIRED";
      return;
    }

    const hours = Math.floor(remaining / 3600000);
    const minutes = Math.floor((remaining % 3600000) / 60000);
    const seconds = Math.floor((remaining % 60000) / 1000);

    element.textContent =
      String(hours).padStart(2, "0") + ":" +
      String(minutes).padStart(2, "0") + ":" +
      String(seconds).padStart(2, "0");
  });
}

/* This browser-side GPS check is a convenience check, not tamper-proof.
   Production attendance must also validate session, student approval,
   location and distance in a trusted server-side RPC with strict RLS. */
async function checkGPS(sessionId) {
  try {
    requireApprovedStudent();

    if (FACE_VERIFY_ENDPOINT && !faceVerifiedForCurrentSession) {
      throw new Error("Please complete secure face identity verification before recording attendance.");
    }

    await withLoading("Checking attendance session...", async () => {
      const { data: session, error } = await supabaseClient
        .from("attendance_sessions")
        .select("id,location_id,expires_at,is_open")
        .eq("id", sessionId)
        .single();

      if (error) throw error;
      if (!session.is_open || new Date(session.expires_at) <= new Date()) {
        throw new Error("This attendance session has expired or was closed.");
      }

      showLoading("Getting your GPS location...");
      const position = await getCurrentPosition();

      const { data: location, error: locationError } = await supabaseClient
        .from("attendance_locations")
        .select("name,latitude,longitude,radius_metres")
        .eq("id", session.location_id)
        .single();

      if (locationError) throw locationError;

      const latitude = position.coords.latitude;
      const longitude = position.coords.longitude;
      const accuracy = position.coords.accuracy;

      if (!Number.isFinite(accuracy) || accuracy > 100) {
        throw new Error("GPS accuracy is too low. Move to an open area and try again.");
      }

      const distance = calculateDistance(
        latitude, longitude,
        Number(location.latitude), Number(location.longitude)
      );

      if (distance > Number(location.radius_metres)) {
        throw new Error(
          `You are outside the permitted area. Your estimated distance is ${Math.round(distance)} metres.`
        );
      }

      showLoading("Recording attendance...");

      const { error: attendanceError } = await supabaseClient
        .from("attendance_records")
        .insert({
          session_id: session.id,
          student_id: currentStudent.id,
          latitude,
          longitude,
          distance_metres: distance,
          attendance_time: new Date().toISOString()
        });

      if (attendanceError) {
        if (attendanceError.code === "23505") {
          throw new Error("You have already recorded attendance for this session.");
        }
        throw attendanceError;
      }

      showSuccess(`Attendance recorded successfully at ${location.name}.`);
      speak("Attendance recorded successfully.");
    });
  } catch (error) {
    reportError(error);
  }
}

/* =========================
   12. ATTENDANCE RECORDS
========================= */

async function loadAttendanceRecords() {
  requireAdmin();

  const box = $("attendanceRecords");
  if (box) box.textContent = "Loading attendance records...";

  try {
    const { data, error } = await supabaseClient
      .from("attendance_records")
      .select(`
        id,attendance_time,distance_metres,
        students(full_name,matric_number),
        attendance_sessions(
          courses(course_code),
          attendance_locations(name)
        )
      `)
      .order("attendance_time", { ascending: false })
      .limit(500);

    if (error) throw error;

    if (box) {
      box.innerHTML = data.map(record => `
        <div class="item-card">
          <strong>${escapeHTML(record.students?.full_name)}</strong>
          <p>Matric: ${escapeHTML(record.students?.matric_number)}</p>
          <p>Course: ${escapeHTML(record.attendance_sessions?.courses?.course_code)}</p>
          <p>Location: ${escapeHTML(record.attendance_sessions?.attendance_locations?.name)}</p>
          <p>Distance: ${Math.round(Number(record.distance_metres) || 0)} metres</p>
          <p>Time: ${escapeHTML(safeDate(record.attendance_time))}</p>
        </div>
      `).join("") || "No attendance records found.";
    }
  } catch (error) {
    if (box) box.textContent = "Unable to load attendance records.";
    throw error;
  }
}

/* =========================
   13. CAMERA UTILITIES
========================= */

async function openCamera(videoElement, streamName) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Camera access requires HTTPS and a supported browser.");
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "user" },
    audio: false
  });

  videoElement.srcObject = stream;
  videoElement.hidden = false;
  await videoElement.play();

  return stream;
}

function stopStream(stream) {
  if (stream) stream.getTracks().forEach(track => track.stop());
}

function stopCamera() {
  stopStream(cameraStream);
  cameraStream = null;

  const video = $("camera");
  if (video) {
    video.pause();
    video.srcObject = null;
    video.hidden = true;
  }
}

async function startCamera() {
  try {
    requireApprovedStudent();
    stopCamera();

    cameraStream = await openCamera($("camera"), "attendance");
    setText("faceMessage", "Camera is live. This is a camera preview, not identity verification.");
    speak("Camera is ready. Follow the instructions on the screen.");
  } catch (error) {
    setText("faceMessage", error.message);
    reportError(error, "faceMessage");
  }
}

function stopRegisterCamera() {
  stopStream(registerCameraStream);
  registerCameraStream = null;

  const video = $("registerCamera");
  if (video) {
    video.pause();
    video.srcObject = null;
    video.hidden = true;
  }
}

async function startRegisterCamera() {
  try {
    stopRegisterCamera();
    registerCameraStream = await openCamera($("registerCamera"), "registration");
    setText("registerFaceMessage", "Camera ready. Centre your face and make sure the lighting is clear.");
    speak("Camera ready. Centre your face in the frame.");
  } catch (error) {
    setText("registerFaceMessage", error.message);
    reportError(error, "registerFaceMessage");
  }
}

function captureRegisterFace() {
  const video = $("registerCamera");
  const canvas = $("registerFaceCanvas");
  const preview = $("registerFacePreview");

  if (!registerCameraStream || !video?.videoWidth || !canvas) {
    showMessage("registerFaceMessage", "Start the camera before capturing a photo.", "error");
    return;
  }

  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d").drawImage(video, 0, 0);

  if (preview) {
    preview.src = canvas.toDataURL("image/jpeg", 0.88);
    preview.hidden = false;
  }

  showMessage("registerFaceMessage", "Photo preview captured. It has not been enrolled or verified.", "info");
  speak("Photo preview captured. This does not complete identity verification.");
}

/* =========================
   14. SECURE FACE ENROLMENT
========================= */

/* The endpoint must be implemented by a trusted backend/provider.
   This code intentionally does not store face photos or face templates
   in localStorage, sessionStorage, or the public students table. */

async function startFaceEnrollment() {
  try {
    requireApprovedStudent();

    if (!$("faceConsent")?.checked) {
      throw new Error("Please read and accept the face verification consent before continuing.");
    }

    if (!FACE_ENROLL_ENDPOINT) {
      throw new Error(
        "Secure face enrolment is not configured yet. Camera preview is available, but identity enrolment cannot be completed until a trusted backend endpoint is connected."
      );
    }

    stopFaceEnrollment();
    faceEnrollmentStream = await openCamera($("faceCamera"), "face-enrolment");

    setText("faceEnrollmentMessage", "Camera is live. Follow the spoken guidance.");
    speak("Look directly at the camera. Keep your face centred. Remove anything covering your face if you can do so comfortably.");
  } catch (error) {
    setText("faceEnrollmentMessage", error.message);
    reportError(error, "faceEnrollmentMessage");
  }
}

function stopFaceEnrollment() {
  stopStream(faceEnrollmentStream);
  faceEnrollmentStream = null;

  const video = $("faceCamera");
  if (video) {
    video.pause();
    video.srcObject = null;
    video.hidden = true;
  }
  setText("faceEnrollmentMessage", "Camera stopped.");
}

async function captureAndEnrollFace() {
  try {
    requireApprovedStudent();

    if (!FACE_ENROLL_ENDPOINT) {
      throw new Error("Secure face enrolment backend is not configured.");
    }
    if (!faceEnrollmentStream) {
      throw new Error("Start the face camera first.");
    }

    const video = $("faceCamera");
    if (!video?.videoWidth) throw new Error("Camera is not ready.");

  const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d").drawImage(video, 0, 0);

    const blob = await new Promise(resolve =>
      canvas.toBlob(resolve, "image/jpeg", 0.88)
    );
    if (!blob) throw new Error("Unable to capture an image.");

    await withLoading("Securely enrolling your face...", async () => {
      const form = new FormData();
      form.append("face_image", blob, "face-enrolment.jpg");
      form.append("student_id", currentStudent.id);

      const { data: authData } = await supabaseClient.auth.getSession();
      const token = authData.session?.access_token;
      if (!token) throw new Error("Your login session has expired. Sign in again.");

      const response = await fetch(FACE_ENROLL_ENDPOINT, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form
      });

      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true) {
        throw new Error(result.message || "Secure face enrolment failed.");
      }
    });

    setText("faceEnrollmentMessage", "Face enrolment completed by the configured verification service.");
    showSuccess("Face enrolment completed.");
    speak("Face enrolment completed successfully.");
  } catch (error) {
    reportError(error, "faceEnrollmentMessage");
  }
}

/* =========================
   15. SECURE FACE VERIFICATION
========================= */

async function verifyFaceWithBackend() {
  requireApprovedStudent();

  if (!FACE_VERIFY_ENDPOINT) {
    throw new Error(
      "Live face identity verification is not configured. The camera preview alone cannot verify who you are."
    );
  }

  const video = $("faceVideo");
  if (!video || !video.srcObject) {
    throw new Error("Please start the camera first.");
  }

  const image = captureVideoFrame(video);

  if (!image) {
    throw new Error("Could not capture your face. Try again.");
  }

  const response = await fetch(FACE_VERIFY_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      image,
      matric_number: currentStudent.matric_number,
      user_id: currentUser.id
    })
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok || result.success !== true) {
    throw new Error(result.message || "Face verification failed.");
  }

  faceVerifiedForCurrentSession = true;

  setText("faceMessage", "Face verification successful.");
  showSuccess("Your identity has been verified.");
  speak("Face verification successful.");
}

/* =========================
   16. ADMIN MANAGEMENT
========================= */

async function loadAdminUsers() {
  requireAdmin();

  const list = $("adminUsersList");
if (!list) return;

  list.innerHTML = "<p>Loading administrators...</p>";

  const { data, error } = await supabaseClient
    .from("admin_users")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw error;

  if (!data || data.length === 0) {
    list.innerHTML = "<p>No administrators found.</p>";
    return;
  }

  list.innerHTML = "";

  data.forEach(admin => {
    const item = document.createElement("div");
    item.className = "admin-user-item";

    const email = escapeHTML(admin.email || "Administrator");
    const userId = escapeHTML(admin.user_id || "");

    item.innerHTML = `
      <div>
        <strong>${email}</strong>
        <small>${userId}</small>
      </div>
      <button
        type="button"
        class="danger-button"
        onclick="removeAdmin('${userId}')">
        Remove access
      </button>
    `;

    list.appendChild(item);
  });
}

async function handleAdminUserSubmit(event) {
  event.preventDefault();

  try {
    requireAdmin();

    const email = $("adminEmail")?.value.trim().toLowerCase();

    if (!email) {
      throw new Error("Enter the administrator's email address.");
    }

    await withLoading("Adding administrator...", async () => {
      const { error } = await supabaseClient.rpc(
        "manage_faceattend_admin",
        {
          target_email: email,
          admin_action: "add"
        }
      );

      if (error) throw error;
    });

    $("adminUserForm")?.reset();

    showSuccess("Administrator access granted.");
    await loadAdminUsers();

  } catch (error) {
    reportError(error);
  }
}

async function removeAdmin(userId) {
  try {
    requireAdmin();

    if (!userId) {
      throw new Error("Administrator ID is missing.");
    }

    if (!confirm("Remove administrator access from this user?")) {
      return;
    }

    await withLoading("Removing administrator...", async () => {
      const { error } = await supabaseClient.rpc(
        "manage_faceattend_admin",
        {
          target_user_id: userId,
          admin_action: "remove"
        }
      );

      if (error) throw error;
    });

    showSuccess("Administrator access removed.");
    await loadAdminUsers();

  } catch (error) {
    reportError(error);
  }
}

/* =========================
   17. ADMIN DASHBOARD REFRESH
========================= */

async function refreshAdminDashboard() {
  requireAdmin();

  const tasks = [
    loadStudents(),
    loadCourses(),
    loadLocations(),
    loadRecipients(),
    loadAttendanceRecords(),
    loadAdminUsers(),
    loadAdminSessions()
  ];

  const results = await Promise.allSettled(tasks);
  const failures = results.filter(
    result => result.status === "rejected"
  );

  if (failures.length) {
    console.error(
      "Some administrator sections could not load:",
      failures
    );

    showSuccess(
      `${tasks.length - failures.length} of ${tasks.length} admin sections loaded.`
    );
  }
}

/* =========================
   18. LOGOUT
========================= */

async function logout() {
  try {
    stopCamera();
    stopRegisterCamera();
    stopFaceEnrollment();
    stopVoice();

    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }

    const { error } = await supabaseClient.auth.signOut();

    if (error) throw error;

    currentUser = null;
    currentStudent = null;
    currentAdmin = false;
    faceVerifiedForCurrentSession = false;

    if ($("logoutBtn")) {
      $("logoutBtn").hidden = true;
    }

    showPage("welcome");
    showSuccess("Logged out successfully.");

  } catch (error) {
    reportError(error);
  }
}

/* =========================
   19. EVENT CONNECTIONS
========================= */

function connect(id, eventName, handler) {
  const element = $(id);

  if (!element) {
    console.warn(
      `Element #${id} was not found. Its event was not connected.`
    );
    return;
  }

  element.addEventListener(eventName, handler);
}

function connectEvents() {
  connect("registerForm", "submit", handleRegistration);
  connect("loginForm", "submit", handleLogin);
  connect("courseForm", "submit", handleCourseSubmit);
  connect("locationForm", "submit", handleLocationSubmit);
  connect("recipientForm", "submit", handleRecipientSubmit);
  connect("sessionForm", "submit", handleSessionSubmit);
  connect("adminUserForm", "submit", handleAdminUserSubmit);

  connect("logoutBtn", "click", logout);
  connect("voiceToggle", "click", toggleVoice);

  connect("faceButton", "click", startCamera);
  connect("stopCameraButton", "click", stopCamera);

  connect("verifyFaceButton", "click", async () => {
    try {
      await withLoading(
        "Verifying your identity...",
        verifyFaceWithBackend
      );
    } catch (error) {
      reportError(error, "faceMessage");
    }
  });

  connect("startRegisterCamera", "click", startRegisterCamera);
  connect("captureRegisterFace", "click", captureRegisterFace);
  connect("stopRegisterCamera", "click", stopRegisterCamera);

  connect("startFaceEnrollment", "click", startFaceEnrollment);
  connect("captureFaceEnrollment", "click", captureAndEnrollFace);
  connect("stopFaceEnrollment", "click", stopFaceEnrollment);

  connect("refreshRecordsButton", "click", async () => {
    try {
      await withLoading(
        "Refreshing attendance records...",
        loadAttendanceRecords
      );

      showSuccess("Attendance records refreshed.");

    } catch (error) {
      reportError(error);
    }
  });

  connect("refreshStudentsButton", "click", async () => {
    try {
      await loadStudents();
    } catch (error) {
      reportError(error);
    }
  });

  connect("refreshSessionsButton", "click", async () => {
    try {
      await loadAdminSessions();
    } catch (error) {
      reportError(error);
    }
  });
}

/* =========================
   20. GLOBAL FUNCTIONS
   Used by existing inline HTML onclick attributes.
========================= */

Object.assign(window, {
  showPage,
  showAdminSection,
  changeStudentStatus,
  deleteStudent,
  deleteLocation,
  deleteRecipient,
  stopAttendance,
  checkGPS,
  startCamera,
  stopCamera,
  startRegisterCamera,
  captureRegisterFace,
  stopRegisterCamera,
  startFaceEnrollment,
  stopFaceEnrollment,
  captureAndEnrollFace,
  openFaceEnrollment,
  loadStudents,
  loadCourses,
  loadLocations,
  loadRecipients,
  loadAttendanceRecords,
  loadAdminUsers,
  loadAdminSessions,
  removeAdmin,
  refreshAdminDashboard,
  speak,
  toggleVoice
});

function openFaceEnrollment() {
  if (!currentUser || !currentStudent) {
    alert("Please log in with your student account first.");
    return;
  }

  setText("faceStudentName", currentStudent.full_name);
  setText("faceStudentMatric", currentStudent.matric_number);

  showPage("faceEnrollment");
}

/* =========================
   21. APPLICATION STARTUP
========================= */

async function initializeApplication() {
  connectEvents();
  updateVoiceButton();

  showPage("welcome");

  if ($("logoutBtn")) {
    $("logoutBtn").hidden = true;
  }

  try {
    const { data, error } =
      await supabaseClient.auth.getSession();

    if (error) throw error;

    if (data.session?.user) {
      currentUser = data.session.user;
      await loadDashboard();
    }

  } catch (error) {
    console.error("Session restore failed:", error);
  }

  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") {
      currentUser = null;
      currentStudent = null;
      currentAdmin = false;
      faceVerifiedForCurrentSession = false;

    } else if (session?.user) {
      currentUser = session.user;
    }
  });

  console.log(
    "Mechatronics Online Attendance System initialized."
  );
}

if (document.readyState === "loading") {
  document.addEventListener(
    "DOMContentLoaded",
    initializeApplication,
    { once: true }
  );
} else {
  initializeApplication();
}

/* ==========================================
   MECHATRONICS FACE PHOTO VERIFICATION
========================================== */

let enrolledFacePhoto = null;

async function captureAndEnrolFace() {
  try {
    if (!currentUser || !currentStudent) {
      throw new Error("Please log in first.");
    }

    if (currentStudent.approval_status !== "approved") {
      throw new Error("Your student account must be approved first.");
    }

    if (!$("faceConsent").checked) {
      throw new Error("Please provide camera consent.");
    }

    if (!faceEnrollmentStream) {
      throw new Error("Start your camera first.");
    }

    const video = $("faceCamera");

    if (!video.videoWidth) {
      throw new Error("Camera is not ready.");
    }

    showLoading("Capturing verification photo...");

    const canvas = document.createElement("canvas");

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    canvas.getContext("2d").drawImage(
      video,
      0,
      0,
      canvas.width,
      canvas.height
    );

    const blob = await new Promise(resolve =>
      canvas.toBlob(resolve, "image/jpeg", 0.85)
    );

    if (!blob) {
      throw new Error("Unable to capture photo.");
    }

    enrolledFacePhoto = blob;

    showLoading("Uploading securely...");

    const filePath =
      currentUser.id + "/" +
      Date.now() + ".jpg";

    const { error: uploadError } =
      await supabaseClient.storage
        .from("student-face-checks")
        .upload(filePath, blob, {
          contentType: "image/jpeg",
          upsert: false
        });

    if (uploadError) throw uploadError;

    const { error: recordError } =
      await supabaseClient
        .from("face_verifications")
        .insert({
          user_id: currentUser.id,
          student_id: currentStudent.id,
          photo_path: filePath,
          status: "pending"
        });

    if (recordError) {
      await supabaseClient.storage
        .from("student-face-checks")
        .remove([filePath]);

      throw recordError;
    }

    $("faceEnrollmentMessage").textContent =
      "Photo submitted successfully. Awaiting administrator review.";

    showSuccess("Verification photo submitted.");

    stopFaceEnrollment();

  } catch (error) {
    reportError(error, "faceEnrollmentMessage");
  } finally {
    hideLoading();
  }
}

/* CONNECT CAPTURE BUTTON */

$("captureFaceEnrollment")?.addEventListener(
  "click",
  captureAndEnrolFace
);

/* ==========================================
   FACE VERIFICATION ADMIN REVIEW
========================================== */

async function loadFaceVerifications() {
  if (!currentAdmin) return;

  const box = $("faceVerificationList");
  box.textContent = "Loading verification submissions...";

  try {
    const { data, error } = await supabaseClient
      .from("face_verifications")
      .select(`
        id,
        user_id,
        student_id,
        photo_path,
        status,
        created_at,
        students(full_name, matric_number, department)
      `)
      .order("created_at", { ascending: false });

    if (error) throw error;

    if (!data.length) {
      box.textContent = "No verification submissions yet.";
      return;
    }

    const cards = await Promise.all(data.map(async item => {
      const { data: photo, error: photoError } =
        await supabaseClient.storage
          .from("student-face-checks")
          .createSignedUrl(item.photo_path, 60);

      const student = item.students || {};

      return `
        <div class="item-card">
          <h3>${escapeHTML(student.full_name || "Unknown student")}</h3>

          <p>Matric: ${escapeHTML(student.matric_number || "")}</p>
          <p>Department: ${escapeHTML(student.department || "")}</p>
          <p>Status: ${escapeHTML(item.status)}</p>

          ${
            !photoError && photo?.signedUrl
              ? `<img
                  src="${escapeHTML(photo.signedUrl)}"
                  alt="Student verification submission"
                  style="width:100%;max-width:300px;border-radius:12px;"
                >`
              : "<p>Photo unavailable.</p>"
          }

          ${
            item.status === "pending"
              ? `
                <button class="success"
                  onclick="reviewFaceVerification('${item.id}','approved')">
                  Approve Verification
                </button>

                <button class="danger"
                  onclick="reviewFaceVerification('${item.id}','rejected')">
                  Reject Verification
                </button>
              `
              : ""
          }
        </div>
      `;
    }));

    box.innerHTML = cards.join("");

  } catch (error) {
    box.textContent = "Unable to load verification submissions.";
    reportError(error);
  }
}

async function reviewFaceVerification(id, status) {
  if (!currentAdmin) return;

  if (!["approved", "rejected"].includes(status)) return;

    if (!confirm("Confirm this verification decision?")) return;

  showLoading("Updating verification...");

  try {
    const { error } = await supabaseClient
      .from("face_verifications")
      .update({
        status,
        reviewed_at: new Date().toISOString()
      })
      .eq("id", id)
      .eq("status", "pending");

    if (error) throw error;

    showSuccess("Verification decision saved.");

    await loadFaceVerifications();

  } catch (error) {
    reportError(error);
  } finally {
    hideLoading();
  }
}

/* =====================================
   MECHATRONICS FACE ENROLLMENT
===================================== */

async function requestFaceEnrollment(consentAccepted) {
  if (!consentAccepted) {
    alert("Please review and accept the consent notice first.");
    return;
  }

  try {
    const { data: sessionData, error: sessionError } =
      await supabaseClient.auth.getSession();

    if (sessionError || !sessionData.session) {
      alert("Please log in first.");
      return;
    }

    const { data, error } =
      await supabaseClient.functions.invoke("face-enroll", {
        body: {
          consent: true,
          consentVersion: "1.0"
        }
      });

    if (error) {
      console.error("Face enrollment error:", error);
      alert("Unable to submit your verification request.");
      return;
    }

    if (!data?.success) {
      alert(data?.message || "Verification request failed.");
      return;
    }

    alert(data.message);

  } catch (error) {
    console.error(error);
    alert("An unexpected error occurred.");
  }
}

/* =====================================
   MECHATRONICS CONSENT DEMO
===================================== */

(function setupConsentDemo() {
  function initialize() {
    const checkbox = document.getElementById("faceConsentCheckbox");
    const consentButton = document.getElementById("faceConsentButton");
    const withdrawButton = document.getElementById("withdrawFaceConsentButton");
    const message = document.getElementById("faceConsentMessage");

    if (!checkbox || !consentButton || !withdrawButton || !message) {
      return;
    }

    let consentGiven = false;

    checkbox.addEventListener("change", function () {
      consentButton.disabled = !checkbox.checked || consentGiven;
    });

    consentButton.addEventListener("click", function () {
      if (!checkbox.checked) {
        message.textContent = "Please read the notice first.";
        return;
      }

      consentGiven = true;
      consentButton.disabled = true;
      checkbox.disabled = true;

      message.textContent =
        "Demo consent recorded. No biometric information was collected.";

      withdrawButton.disabled = false;
    });

    withdrawButton.addEventListener("click", function () {
      consentGiven = false;
      checkbox.checked = false;
      checkbox.disabled = false;

      consentButton.disabled = true;
      withdrawButton.disabled = false;

      message.textContent =
        "Demo consent withdrawn. No biometric information was collected.";
    });

    withdrawButton.disabled = false;
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize);
  } else {
    initialize();
  }
})();

/* =====================================
   MECHATRONICS LIVE CAMERA PREVIEW
   PREVIEW ONLY - NO FACE RECORDING
===================================== */

(function setupMechatronicsCamera() {
  let cameraStream = null;

  const video = document.getElementById("faceCamera");
  const startButton = document.getElementById("startCameraBtn");
  const stopButton = document.getElementById("stopCameraBtn");
  const voiceButton = document.getElementById("voiceGuideBtn");
  const status = document.getElementById("cameraStatus");
  const placeholder = document.getElementById("cameraPlaceholder");

  if (!video || !startButton || !stopButton || !voiceButton) {
    return;
  }

  function speak(message) {
    if (!("speechSynthesis" in window)) {
      status.textContent = "Voice guidance is unavailable in this browser.";
      return;
    }

    window.speechSynthesis.cancel();

    const speech = new SpeechSynthesisUtterance(message);
    speech.rate = 0.9;
    speech.pitch = 1;
    speech.volume = 1;

    window.speechSynthesis.speak(speech);
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      status.textContent =
        "Camera unavailable. Open the website using HTTPS.";
      return;
    }

    try {
      status.textContent = "Requesting camera permission...";

      cameraStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: "user",
          width: { ideal: 640 },
          height: { ideal: 480 }
        }
      });

      video.srcObject = cameraStream;
      video.style.display = "block";
      placeholder.style.display = "none";

      startButton.disabled = true;
      stopButton.disabled = false;

      status.textContent =
                "Camera preview active. No face is being recorded.";

      speak("Camera is ready. This is a preview only.");

    } catch (error) {
      console.error("Camera error:", error);

      status.textContent =
        error.name === "NotAllowedError"
          ? "Camera permission was denied."
          : "Unable to start camera. Check browser permissions.";
    }
  }

  function stopCamera() {
    if (cameraStream) {
      cameraStream.getTracks().forEach(track => track.stop());
      cameraStream = null;
    }

    video.srcObject = null;
    video.style.display = "none";
    placeholder.style.display = "block";

    startButton.disabled = false;
    stopButton.disabled = true;

    status.textContent = "Camera is off.";

    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }

  startButton.addEventListener("click", startCamera);
  stopButton.addEventListener("click", stopCamera);

  voiceButton.addEventListener("click", function () {
    speak(
      "Welcome to Mechatronics Online Attendance. " +
      "Position your face inside the guide. " +
      "This camera preview does not identify or record faces."
    );
  });

  window.addEventListener("pagehide", stopCamera);
})();