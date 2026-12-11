
/* FACEATTEND - PART 1 */

const SUPABASE_URL =
"https://adfjjwtshetncuopfdft.supabase.co";

const SUPABASE_ANON_KEY =
"sb_publishable_ouXyghbDxC_TibTkzF_OnA_W9RLGzve";

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY
);

// GLOBAL VARIABLES
let currentUser = null;
let currentStudent = null;
let currentAdmin = false;
let cameraStream = null;
let countdownTimer = null;
let voiceLanguage = "en";

// SHORTCUTS
const $ = id => document.getElementById(id);

const getValue = id =>
  $(id)?.value?.trim() || "";

// MESSAGE DISPLAY
function setMessage(id, text, type = "info") {
  const element = $(id);
  if (!element) return;

  element.textContent = text;
  element.className = "message " + type;
}

// SAFE HTML TEXT
function safe(text) {
  return String(text ?? "").replace(
    /[&<>"']/g,
    character => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[character]
  );
}

// PAGE NAVIGATION
function showPage(id) {
  document.querySelectorAll("main section").forEach(
    section => section.hidden = true
  );

  const page = $(id);
  if (page) page.hidden = false;

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
}

// SOUND EFFECTS
function playSound(type = "success") {
  try {
    const Audio =
      window.AudioContext ||
      window.webkitAudioContext;

    if (!Audio) return;

    const context = new Audio();
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.connect(gain);
    gain.connect(context.destination);

    oscillator.type = "sine";

    oscillator.frequency.value =
      type === "error" ? 180 :
      type === "click" ? 420 : 700;

    gain.gain.setValueAtTime(
      0.12,
      context.currentTime
    );

    gain.gain.exponentialRampToValueAtTime(
      0.001,
      context.currentTime + 0.2
    );

    oscillator.start();
    oscillator.stop(context.currentTime + 0.2);

    oscillator.onended = () => context.close();

  } catch (error) {
    console.log("Sound unavailable");
  }
}

// BUTTON ANIMATION AND SOUND
document.addEventListener("click", event => {
  const button = event.target.closest("button");

  if (!button || button.disabled) return;

  playSound("click");

  button.classList.add("button-pressed");

  setTimeout(() => {
    button.classList.remove("button-pressed");
  }, 180);
});

// VOICE GUIDANCE
function speak(text) {
  if (!("speechSynthesis" in window)) return;

  window.speechSynthesis.cancel();

  const speech =
    new SpeechSynthesisUtterance(text);

  speech.lang = "en-NG";
  speech.rate = 0.9;

  window.speechSynthesis.speak(speech);
}

function setVoiceLanguage(language) {
  voiceLanguage =
    language === "pidgin" ? "pidgin" : "en";
}

// ERROR HANDLING
function reportError(error) {
  console.error(error);
  playSound("error");

  alert(
    error?.message ||
    "Something went wrong. Please try again."
  );
}

// GET STUDENT PROFILE
async function getStudentProfile(userId) {
  const { data, error } = await supabaseClient
    .from("students")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;

  return data;
}

// STUDENT REGISTRATION
async function handleRegistration(event) {
  event.preventDefault();

  const button = $("registerForm")
    ?.querySelector('button[type="submit"]');

  if (button) button.disabled = true;

  try {
    const profile = {
      full_name: getValue("fullname"),
      matric_number: getValue("matric"),
      department: getValue("department"),
      level: getValue("level")
    };

    const email = getValue("email");
    const password = $("password")?.value || "";

    if (
      !profile.full_name ||
      !profile.matric_number ||
      !profile.department ||
      !profile.level ||
      !email ||
      !password
    ) {
      throw new Error("Please complete every field.");
    }

    if (password.length < 8) {
      throw new Error(
        "Password must contain at least 8 characters."
      );
    }

    if (!$("consent")?.checked) {
      throw new Error(
        "Please accept the registration declaration."
      );
    }

    setMessage(
      "registerMessage",
      "Creating your account...",
      "info"
    );

    const { data, error } =
      await supabaseClient.auth.signUp({
        email,
        password,
        options: {
          data: profile
        }
      });

    if (error) throw error;

    // CREATE PROFILE WHEN SESSION EXISTS
    if (data.session && data.user) {
      const { error: profileError } =
        await supabaseClient
          .from("students")
          .insert({
            id: data.user.id,
            user_id: data.user.id,
            ...profile,
            approval_status: "pending"
          });

      if (profileError) throw profileError;
    }

    setMessage(
      "registerMessage",
      data.session
        ? "Registration successful! Awaiting admin approval."
        : "Account created! Check your Gmail for the confirmation link.",
      "success"
    );

    playSound("success");

    speak(
      data.session
        ? "Registration successful. Please wait for admin approval."
        : "Account created. Please check your email."
    );

    $("registerForm").reset();

  } catch (error) {
    console.error("Registration error:", error);

    setMessage(
      "registerMessage",
      error.message,
      "error"
    );

    playSound("error");

  } finally {
    if (button) button.disabled = false;
  }
}

// CONNECT REGISTRATION FORM
if ($("registerForm")) {
  $("registerForm").addEventListener(
    "submit",
    handleRegistration
  );
}

/* FACEATTEND - PART 2 */

// ==========================================
// LOGIN
// ==========================================

async function handleLogin(event) {
  event.preventDefault();

  const button = $("loginForm")
    ?.querySelector('button[type="submit"]');

  if (button) button.disabled = true;

  try {
    setMessage("loginMessage", "Logging in...", "info");

    const { data, error } =
      await supabaseClient.auth.signInWithPassword({
        email: getValue("loginEmail"),
        password: $("loginPassword").value
      });

    if (error) throw error;

    currentUser = data.user;

    await loadDashboard();

    playSound("success");

  } catch (error) {
    setMessage(
      "loginMessage",
      error.message,
      "error"
    );

    playSound("error");

  } finally {
    if (button) button.disabled = false;
  }
}

if ($("loginForm")) {
  $("loginForm").addEventListener(
    "submit",
    handleLogin
  );
}

// ==========================================
// LOAD USER DASHBOARD
// ==========================================

async function loadDashboard() {
  if (!currentUser) return;

  $("logoutBtn").hidden = false;

  try {
    // CHECK ADMIN ACCOUNT
    const { data: admin, error: adminError } =
      await supabaseClient
        .from("admin_users")
        .select("role")
        .eq("user_id", currentUser.id)
        .maybeSingle();

    if (adminError) throw adminError;

    if (admin) {
      currentAdmin = true;

      showPage("adminPortal");

      await Promise.all([
        loadStudents(),
        loadCourses(),
        loadLocations(),
        loadRecipients()
      ]);

      return;
    }

    // FIND STUDENT PROFILE
    const student =
      await getStudentProfile(currentUser.id);

    if (!student) {
      throw new Error(
        "Student profile not found. Contact the administrator."
      );
    }

    currentStudent = student;

    showPage("studentPortal");

    $("studentName").textContent =
      student.full_name || "";

    $("studentMatric").textContent =
      student.matric_number || "";

    $("studentDepartment").textContent =
      student.department || "";

    $("studentLevel").textContent =
      student.level || "";

    $("studentStatus").textContent =
      student.approval_status || "pending";

    if (student.approval_status === "approved") {
      await loadSessions();

      speak("Welcome to FaceAttend.");

    } else if (student.approval_status === "pending") {
      $("attendanceSessions").textContent =
        "Your application is awaiting admin approval.";

      speak("Your application is still awaiting approval.");

    } else {
      $("attendanceSessions").textContent =
        "Your application was rejected. Please contact the administrator.";
    }

  } catch (error) {
    reportError(error);
  }
}

// ==========================================
// ADMIN - LOAD STUDENTS
// ==========================================

async function loadStudents() {
  const { data, error } = await supabaseClient
    .from("students")
    .select(
      "id,full_name,matric_number,department,level,approval_status"
    )
    .order("created_at", { ascending: false })
    .range(0, 999);

  if (error) return reportError(error);

  $("totalStudents").textContent = data.length;

  $("pendingStudents").textContent =
    data.filter(
      student =>
        student.approval_status === "pending"
    ).length;

  $("studentList").innerHTML = data.map(student => `
    <div class="item-card">
      <h3>${safe(student.full_name)}</h3>

      <p>Matric: ${safe(student.matric_number)}</p>

      <p>Department: ${safe(student.department)}</p>

      <p>Level: ${safe(student.level)}</p>

      <p>Status:
        <strong>${safe(student.approval_status)}</strong>
      </p>

      <button class="success"
        onclick="changeStudentStatus('${student.id}','approved')">
        Approve
      </button>

      <button class="danger"
        onclick="changeStudentStatus('${student.id}','rejected')">
        Reject
      </button>

      <button class="secondary"
        onclick="deleteStudent('${student.id}')">
        Delete
      </button>
    </div>
  `).join("") || "No student applications found.";
}

// ==========================================
// APPROVE OR REJECT STUDENTS
// ==========================================

async function changeStudentStatus(id, status) {
  if (!currentAdmin) return;

  const action =
    status === "approved" ? "approve" : "reject";

  if (!confirm(`Are you sure you want to ${action} this student?`)) {
    return;
  }

  try {
    const { error } = await supabaseClient.rpc(
      "admin_update_student_status",
      {
        student_id: id,
        new_status: status
      }
    );

    if (error) throw error;

    await loadStudents();

    playSound("success");

    alert(`Student ${action}d successfully.`);

  } catch (error) {
    reportError(error);
  }
}

// ==========================================
// DELETE STUDENT
// ==========================================

async function deleteStudent(id) {
  if (!currentAdmin) return;

  if (!confirm(
    "Delete this student profile? This cannot be undone."
  )) return;

  try {
    // Deletes the student profile only.
    // Auth account deletion requires a secure
    // server-side administrator function.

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

// ==========================================
// REFRESH DASHBOARDS
// ==========================================

async function refreshAdminDashboard() {
  if (!currentAdmin) return;

  await Promise.all([
    loadStudents(),
    loadCourses(),
    loadLocations(),
    loadRecipients()
  ]);
}

// ==========================================
// ADMIN - COURSE MANAGEMENT
// ==========================================

async function loadCourses() {
  const { data, error } = await supabaseClient
    .from("courses")
    .select("id,course_code,course_title")
    .order("course_code");

  if (error) return reportError(error);

  $("sessionCourse").innerHTML =
    '<option value="">Select Course</option>' +
    data.map(course => `
      <option value="${course.id}">
        ${safe(course.course_code)} -
        ${safe(course.course_title)}
      </option>
    `).join("");
}

// ADD COURSE
if ($("courseForm")) {
  $("courseForm").addEventListener(
    "submit",
    async event => {
      event.preventDefault();

      if (!currentAdmin) return;

      try {
        const { error } = await supabaseClient
          .from("courses")
          .insert({
            course_code: getValue("courseCode"),
            course_title: getValue("courseTitle")
          });

        if (error) throw error;

        $("courseForm").reset();

        await loadCourses();

        showSuccess("Course added successfully.");

      } catch (error) {
        reportError(error);
      }
    }
  );
}

// ==========================================
// ADMIN - LOCATION MANAGEMENT
// ==========================================

async function loadLocations() {
  const { data, error } = await supabaseClient
    .from("attendance_locations")
    .select(
      "id,name,latitude,longitude,radius_metres"
    )
    .order("name");

  if (error) return reportError(error);

  $("sessionLocation").innerHTML =
    '<option value="">Select Location</option>' +
    data.map(location => `
      <option value="${location.id}">
        ${safe(location.name)}
        (${location.radius_metres}m)
      </option>
    `).join("");

  const locationList = $("locationList");

  if (locationList) {
    locationList.innerHTML = data.map(location => `
      <div class="item-card">
        <strong>${safe(location.name)}</strong>
        <p>Latitude: ${location.latitude}</p>
        <p>Longitude: ${location.longitude}</p>
        <p>Allowed radius: ${location.radius_metres}m</p>
        <button class="danger"
          onclick="deleteLocation('${location.id}')">
          Delete Location
        </button>
      </div>
    `).join("") || "No locations added.";
  }
}

// ADD NEW LOCATION
if ($("locationForm")) {
  $("locationForm").addEventListener(
    "submit",
    async event => {
      event.preventDefault();

      if (!currentAdmin) return;

      try {
        const name = getValue("locationName");
        const latitude = Number(getValue("latitude"));
        const longitude = Number(getValue("longitude"));
        const radius = Number(getValue("radius"));

        if (
          !name ||
          !Number.isFinite(latitude) ||
          !Number.isFinite(longitude) ||
          !Number.isFinite(radius) ||
          latitude < -90 ||
          latitude > 90 ||
          longitude < -180 ||
          longitude > 180 ||
          radius <= 0
        ) {
          throw new Error("Enter valid location details.");
        }

        const { error } = await supabaseClient
          .from("attendance_locations")
          .insert({
            name,
            latitude,
            longitude,
            radius_metres: radius
          });

        if (error) throw error;

        $("locationForm").reset();

        await loadLocations();

        showSuccess("New location added successfully.");

      } catch (error) {
        reportError(error);
      }
    }
  );
}

// DELETE LOCATION
async function deleteLocation(id) {
  if (!currentAdmin) return;

  if (!confirm("Delete this location?")) return;

  const { error } = await supabaseClient
    .from("attendance_locations")
    .delete()
    .eq("id", id);

  if (error) return reportError(error);

  await loadLocations();

  showSuccess("Location deleted.");
}

// ==========================================
// OPEN ATTENDANCE SESSION
// ==========================================

if ($("sessionForm")) {
  $("sessionForm").addEventListener(
    "submit",
    async event => {
      event.preventDefault();

      if (!currentAdmin) return;

      try {
        const courseId = getValue("sessionCourse");
        const locationId = getValue("sessionLocation");

        // DEFAULT SESSION DURATION: 30 MINUTES
        const durationMinutes = 30;

        if (!courseId || !locationId) {
          throw new Error(
            "Select a course and location."
          );
        }

        const expiry = new Date(
          Date.now() + durationMinutes * 60000
        ).toISOString();

        const { error } = await supabaseClient
          .from("attendance_sessions")
          .insert({
            course_id: courseId,
            location_id: locationId,
            created_by: currentUser.id,
            is_open: true,
            expires_at: expiry
          });

        if (error) throw error;

        $("sessionForm").reset();

        showSuccess(
          "Attendance session opened for 30 minutes."
        );

      } catch (error) {
        reportError(error);
      }
    }
  );
}

// ==========================================
// DISTANCE CALCULATION
// ==========================================

function calculateDistance(
  lat1, lon1, lat2, lon2
) {
  const earthRadius = 6371000;

  const radians = number =>
    number * Math.PI / 180;

  const differenceLat =
    radians(lat2 - lat1);

  const differenceLon =
    radians(lon2 - lon1);

  const a =
    Math.sin(differenceLat / 2) ** 2 +
    Math.cos(radians(lat1)) *
    Math.cos(radians(lat2)) *
    Math.sin(differenceLon / 2) ** 2;

  return earthRadius * 2 *
    Math.atan2(
      Math.sqrt(a),
      Math.sqrt(1 - a)
    );
}

// ==========================================
// STUDENT - LOAD ATTENDANCE SESSIONS
// ==========================================

async function loadSessions() {
  const { data, error } = await supabaseClient
    .from("attendance_sessions")
    .select(`
      id,
      location_id,
      expires_at,
      is_open,
      courses(course_code,course_title),
      attendance_locations(name)
    `)
    .eq("is_open", true)
    .gt("expires_at", new Date().toISOString());

  if (error) return reportError(error);

  $("attendanceSessions").innerHTML =
    data.map(session => `
      <div class="item-card">
        <h3>
          ${safe(session.courses?.course_code)}
        </h3>

        <p>
          ${safe(session.courses?.course_title)}
        </p>

        <p>
          Location:
          ${safe(session.attendance_locations?.name)}
        </p>

        <p>Time remaining:</p>

        <strong class="countdown"
          data-expiry="${safe(session.expires_at)}">
          Calculating...
        </strong>

        <button onclick="checkGPS('${session.id}')">
          Verify Location
        </button>
      </div>
    `).join("") ||
    "No open attendance sessions.";

  if (countdownTimer) {
    clearInterval(countdownTimer);
  }

  updateCountdowns();

  countdownTimer = setInterval(
    updateCountdowns,
    1000
  );
}

// ==========================================
// ATTENDANCE COUNTDOWN
// ==========================================

function updateCountdowns() {
  document.querySelectorAll(".countdown").forEach(
    element => {
      const expiry =
        new Date(element.dataset.expiry).getTime();

      const remaining = expiry - Date.now();

      if (remaining <= 0) {
        element.textContent = "EXPIRED";
        element.style.color = "red";
        return;
      }

      const minutes =
        Math.floor(remaining / 60000);

      const seconds =
        Math.floor((remaining % 60000) / 1000);

      element.textContent =
        String(minutes).padStart(2, "0") +
        ":" +
        String(seconds).padStart(2, "0");
    }
  );
}

// ==========================================
// GPS VERIFICATION
// ==========================================

async function checkGPS(sessionId) {
  if (!currentStudent ||
      currentStudent.approval_status !== "approved") {
    return reportError(
      new Error("Only approved students can verify attendance.")
    );
  }

  if (!navigator.geolocation) {
    return reportError(
      new Error("GPS is not supported on this device.")
    );
  }

  try {
    const { data: session, error } =
      await supabaseClient
        .from("attend=======================

async function changeStudentStatus(id, status) {
  if (!currentAdmin) return;

  const action =
    status === "approved" ? "approve" : "reject";

  if (!confirm(`Are you sure you want to ${action} this student?`)) {
    return;
  }

  try {
    const { error } = await supabaseClient.rpc(
      "admin_update_student_status",
      {
        student_id: id,
        new_status: status
      }
    );

    if (error) throw error;

    await loadStudents();

    playSound("success");

    alert(`Student ${action}d successfully.`);

  } catch (error) {
    reportError(error);
  }
}

// ==========================================
// DELETE STUDENT
// ==========================================

async function deleteStudent(id) {
  if (!currentAdmin) return;

  if (!confirm(
    "Delete this student profile? This cannot be undone."
  )) return;

  try {
    // Deletes the student profile only.
    // Auth account deletion requires a secure
    // server-side administrator function.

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

// ==========================================
// REFRESH DASHBOARDS
// ==========================================

async function refreshAdminDashboard() {
  if (!currentAdmin) return;

  await Promise.all([
    loadStudents(),
    loadCourses(),
    loadLocations(),
    loadRecipients()
  ]);
}

// ==========================================
// ADMIN - COURSE MANAGEMENT
// ==========================================

async function loadCourses() {
  const { data, error } = await supabaseClient
    .from("courses")
    .select("id,course_code,course_title")
    .order("course_code");

  if (error) return reportError(error);

  $("sessionCourse").innerHTML =
    '<option value="">Select Course</option>' +
    data.map(course => `
      <option value="${course.id}">
        ${safe(course.course_code)} -
        ${safe(course.course_title)}
      </option>
    `).join("");
}

// ADD COURSE
if ($("courseForm")) {
  $("courseForm").addEventListener(
    "submit",
    async event => {
      event.preventDefault();

      if (!currentAdmin) return;

      try {
        const { error } = await supabaseClient
          .from("courses")
          .insert({
            course_code: getValue("courseCode"),
            course_title: getValue("courseTitle")
          });

        if (error) throw error;

        $("courseForm").reset();

        await loadCourses();

        showSuccess("Course added successfully.");

      } catch (error) {
        reportError(error);
      }
    }
  );
}

// ==========================================
// ADMIN - LOCATION MANAGEMENT
// ==========================================

async function loadLocations() {
  const { data, error } = await supabaseClient
    .from("attendance_locations")
    .select(
      "id,name,latitude,longitude,radius_metres"
    )
    .order("name");

  if (error) return reportError(error);

  $("sessionLocation").innerHTML =
    '<option value="">Select Location</option>' +
    data.map(location => `
      <option value="${location.id}">
        ${safe(location.name)}
        (${location.radius_metres}m)
      </option>
    `).join("");

  const locationList = $("locationList");

  if (locationList) {
    locationList.innerHTML = data.map(location => `
      <div class="item-card">
        <strong>${safe(location.name)}</strong>
        <p>Latitude: ${location.latitude}</p>
        <p>Longitude: ${location.longitude}</p>
        <p>Allowed radius: ${location.radius_metres}m</p>
        <button class="danger"
          onclick="deleteLocation('${location.id}')">
          Delete Location
        </button>
      </div>
    `).join("") || "No locations added.";
  }
}

// ADD NEW LOCATION
if ($("locationForm")) {
  $("locationForm").addEventListener(
    "submit",
    async event => {
      event.preventDefault();

      if (!currentAdmin) return;

      try {
        const name = getValue("locationName");
        const latitude = Number(getValue("latitude"));
        const longitude = Number(getValue("longitude"));
        const radius = Number(getValue("radius"));

        if (
          !name ||
          !Number.isFinite(latitude) ||
          !Number.isFinite(longitude) ||
          !Number.isFinite(radius) ||
          latitude < -90 ||
          latitude > 90 ||
          longitude < -180 ||
          longitude > 180 ||
          radius <= 0
        ) {
          throw new Error("Enter valid location details.");
        }

        const { error } = await supabaseClient
          .from("attendance_locations")
          .insert({
            name,
            latitude,
            longitude,
            radius_metres: radius
          });

        if (error) throw error;

        $("locationForm").reset();

        await loadLocations();

        showSuccess("New location added successfully.");

      } catch (error) {
        reportError(error);
      }
    }
  );
}

// DELETE LOCATION
async function deleteLocation(id) {
  if (!currentAdmin) return;

  if (!confirm("Delete this location?")) return;

  const { error } = await supabaseClient
    .from("attendance_locations")
    .delete()
    .eq("id", id);

  if (error) return reportError(error);

  await loadLocations();

  showSuccess("Location deleted.");
}

// ==========================================
// OPEN ATTENDANCE SESSION
// ==========================================

if ($("sessionForm")) {
  $("sessionForm").addEventListener(
    "submit",
    async event => {
      event.preventDefault();

      if (!currentAdmin) return;

      try {
        const courseId = getValue("sessionCourse");
        const locationId = getValue("sessionLocation");

        // DEFAULT SESSION DURATION: 30 MINUTES
        const durationMinutes = 30;

        if (!courseId || !locationId) {
          throw new Error(
            "Select a course and location."
          );
        }

        const expiry = new Date(
          Date.now() + durationMinutes * 60000
        ).toISOString();

        const { error } = await supabaseClient
          .from("attendance_sessions")
          .insert({
            course_id: courseId,
            location_id: locationId,
            created_by: currentUser.id,
            is_open: true,
            expires_at: expiry
          });

        if (error) throw error;

        $("sessionForm").reset();

        showSuccess(
          "Attendance session opened for 30 minutes."
        );

      } catch (error) {
        reportError(error);
      }
    }
  );
}

// ==========================================
// DISTANCE CALCULATION
// ==========================================

function calculateDistance(
  lat1, lon1, lat2, lon2
) {
  const earthRadius = 6371000;

  const radians = number =>
    number * Math.PI / 180;

  const differenceLat =
    radians(lat2 - lat1);

  const differenceLon =
    radians(lon2 - lon1);

  const a =
    Math.sin(differenceLat / 2) ** 2 +
    Math.cos(radians(lat1)) *
    Math.cos(radians(lat2)) *
    Math.sin(differenceLon / 2) ** 2;

  return earthRadius * 2 *
    Math.atan2(
      Math.sqrt(a),
      Math.sqrt(1 - a)
    );
}

// ==========================================
// STUDENT - LOAD ATTENDANCE SESSIONS
// ==========================================

async function loadSessions() {
  const { data, error } = await supabaseClient
    .from("attendance_sessions")
    .select(`
      id,
      location_id,
      expires_at,
      is_open,
      courses(course_code,course_title),
      attendance_locations(name)
    `)
    .eq("is_open", true)
    .gt("expires_at", new Date().toISOString());

  if (error) return reportError(error);

  $("attendanceSessions").innerHTML =
    data.map(session => `
      <div class="item-card">
        <h3>
          ${safe(session.courses?.course_code)}
        </h3>

        <p>
          ${safe(session.courses?.course_title)}
        </p>

        <p>
          Location:
          ${safe(session.attendance_locations?.name)}
        </p>

        <p>Time remaining:</p>

        <strong class="countdown"
          data-expiry="${safe(session.expires_at)}">
          Calculating...
        </strong>

        <button onclick="checkGPS('${session.id}')">
          Verify Location
        </button>
      </div>
    `).join("") ||
    "No open attendance sessions.";

  if (countdownTimer) {
    clearInterval(countdownTimer);
  }

  updateCountdowns();

  countdownTimer = setInterval(
    updateCountdowns,
    1000
  );
}

// ==========================================
// ATTENDANCE COUNTDOWN
// ==========================================

function updateCountdowns() {
  document.querySelectorAll(".countdown").forEach(
    element => {
      const expiry =
        new Date(element.dataset.expiry).getTime();

      const remaining = expiry - Date.now();

      if (remaining <= 0) {
        element.textContent = "EXPIRED";
        element.style.color = "red";
        return;
      }

      const minutes =
        Math.floor(remaining / 60000);

      const seconds =
        Math.floor((remaining % 60000) / 1000);

      element.textContent =
        String(minutes).padStart(2, "0") +
        ":" +
        String(seconds).padStart(2, "0");
    }
  );
}

// ==========================================
// GPS VERIFICATION
// ==========================================

async function checkGPS(sessionId) {
  if (!currentStudent ||
      currentStudent.approval_status !== "approved") {
    return reportError(
      new Error("Only approved students can verify attendance.")
    );
  }

  if (!navigator.geolocation) {
    return reportError(
      new Error("GPS is not supported on this device.")
    );
  }

  try {
    const { data: session, error } =
      await supabaseClient
        .from("attendce_locations")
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
