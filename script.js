
const SUPABASE_URL = "https://adfjjwtshetncuopfdft.supabase.co";
const SUPABASE_KEY = "sb_publishable_ouXyghbDxC_TibTkzF_OnA_W9RLGzve";

const db = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);

function showPage(page) {
  document.querySelectorAll("main section").forEach(section => {
    section.hidden = true;
  });

  const selected = document.getElementById(page);
  if (selected) selected.hidden = false;
}

function setMessage(id, text) {
  const element = document.getElementById(id);
  if (element) element.textContent = text;
}

// STUDENT REGISTRATION
document.getElementById("registerForm").addEventListener("submit", async function(event) {
  event.preventDefault();

  const button = this.querySelector('button[type="submit"]');

  const fullName = document.getElementById("fullname").value.trim();
  const matric = document.getElementById("matric").value.trim();
  const department = document.getElementById("department").value.trim();
  const level = document.getElementById("level").value;
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;

  button.disabled = true;
  setMessage("message", "Creating student account...");

  try {
    const { data, error } = await db.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          matric_number: matric,
          department,
          level
        }
      }
    });

    if (error) throw error;
    if (!data.user) throw new Error("Account creation could not be confirmed.");

    setMessage(
      "message",
      "Registration successful! Check your email if confirmation is required. Your account is awaiting admin approval."
    );

    this.reset();

  } catch (error) {
    setMessage("message", error.message);
  } finally {
    button.disabled = false;
  }
});

// STUDENT AND ADMIN LOGIN
document.getElementById("loginForm").addEventListener("submit", async function(event) {
  event.preventDefault();

  const button = this.querySelector('button[type="submit"]');
  const email = document.getElementById("loginEmail").value.trim();
  const password = document.getElementById("loginPassword").value;

  button.disabled = true;
  setMessage("loginMessage", "Signing in...");

  try {
    const { data, error } = await db.auth.signInWithPassword({
      email,
      password
    });

    if (error) throw error;

    // Check administrator permission in Supabase
    const { data: isAdmin, error: adminError } =
      await db.rpc("is_admin");

    if (adminError) throw adminError;

    if (isAdmin === true) {
      showPage("adminPortal");
      await loadStudents();
    } else {
      await loadStudentPortal(data.user.id);
    }

  } catch (error) {
    setMessage("loginMessage", error.message);
  } finally {
    button.disabled = false;
  }
});

// STUDENT DASHBOARD
async function loadStudentPortal(userId) {
  setMessage("studentMessage", "Loading student profile...");

  const { data, error } = await db
    .from("students")
    .select("*")
    .eq("id", userId)
    .single();

  if (error) {
    setMessage(
      "studentMessage",
      "Student profile could not be loaded. Please contact the administrator."
    );
    return;
  }

  document.getElementById("studentName").textContent =
    data.full_name || "Not available";

  document.getElementById("studentMatric").textContent =
    data.matric_number || "Not available";

  document.getElementById("studentDepartment").textContent =
    data.department || "Not available";

  document.getElementById("studentLevel").textContent =
    data.level || "Not available";

  const status = data.approval_status || "Pending";

  document.getElementById("studentStatus").textContent = status;

  if (status.toLowerCase() === "approved") {
    setMessage("studentMessage", "Your account has been approved.");
  } else if (status.toLowerCase() === "rejected") {
    setMessage("studentMessage", "Your registration was rejected. Contact the administrator.");
  } else {
    setMessage("studentMessage", "Your account is awaiting administrator approval.");
  }

  showPage("studentPortal");
}

// ADMIN DASHBOARD
async function loadStudents() {
  setMessage("adminMessage", "Loading student records...");

  const list = document.getElementById("studentList");
  list.replaceChildren();

  const { data, error } = await db
    .from("students")
    .select("id, full_name, matric_number, department, level, approval_status")
    .order("full_name");

  if (error) {
    setMessage("adminMessage", "Could not load students: " + error.message);
    return;
  }

  const students = data || [];
  const pending = students.filter(
    student => (student.approval_status || "").toLowerCase() === "pending"
  );

  document.getElementById("totalStudents").textContent = students.length;
  document.getElementById("pendingStudents").textContent = pending.length;

  if (students.length === 0) {
    setMessage("adminMessage", "No student registrations found.");
    return;
  }

  setMessage("adminMessage", "Student records loaded.");

  students.forEach(student => {
    const card = document.createElement("div");
    card.className = "student-card";

    const name = document.createElement("h3");
    name.textContent = student.full_name || "Unnamed student";

    const details = document.createElement("p");
    details.textContent =
      "Matric: " + (student.matric_number || "N/A") +
      " | Department: " + (student.department || "N/A") +
      " | Level: " + (student.level || "N/A");

    const status = document.createElement("p");
    status.textContent = "Status: " + (student.approval_status || "Pending");

    card.append(name, details, status);

    if ((student.approval_status || "").toLowerCase() !== "approved") {
      const approveButton = document.createElement("button");
      approveButton.textContent = "Approve";
      approveButton.addEventListener("click", () => {
        updateStudentStatus(student.id, "Approved");
      });

      card.appendChild(approveButton);
    }

    if ((student.approval_status || "").toLowerCase() !== "rejected") {
      const rejectButton = document.createElement("button");
      rejectButton.textContent = "Reject";
      rejectButton.className = "reject-button";
      rejectButton.addEventListener("click", () => {
        updateStudentStatus(student.id, "Rejected");
      });

      card.appendChild(rejectButton);
    }

    list.appendChild(card);
  });
}

// APPROVE OR REJECT STUDENT
async function updateStudentStatus(studentId, newStatus) {
  const confirmed = confirm(
    "Are you sure you want to mark this student as " + newStatus + "?"
  );

  if (!confirmed) return;

  setMessage("adminMessage", "Updating student status...");

  const { error } = await db.rpc("admin_update_student_status", {
    student_id: studentId,
    new_status: newStatus
  });

  if (error) {
    setMessage("adminMessage", "Update failed: " + error.message);
    return;
  }

  setMessage("adminMessage", "Student status updated successfully.");
  await loadStudents();
}

// LOGOUT
async function logout() {
  const { error } = await db.auth.signOut();

  if (error) {
    alert("Logout failed: " + error.message);
    return;
  }

  document.getElementById("loginForm").reset();
  showPage("welcome");
}
