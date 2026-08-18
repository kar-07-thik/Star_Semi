const Submission = require('../models/Submission');
const User = require('../models/User');
const Activity = require('../models/Activity');
const { sendSuccess, sendError } = require('../utils/response');
const { calculateSubmissionScore } = require('../utils/scoringEngine');
const { reviewSubmission, getProvider } = require('../services/aiReviewService');
const { logAudit } = require('../utils/audit');
const { notifySubmissionStatus } = require('../utils/notify');
const { syncStudentPoints } = require('../services/gamificationService');
const XLSX = require('xlsx');
const { exportRowsAsXlsx } = require('../utils/exporter');

const sanitizeSubmission = (submission) => {
  const plainObject = submission?.toObject ? submission.toObject() : { ...submission };

  if (plainObject.certificateFile && typeof plainObject.certificateFile === 'object' && plainObject.certificateFile.data) {
    plainObject.certificateFile = {
      fileName: plainObject.certificateFile.fileName || '',
      contentType: plainObject.certificateFile.contentType || '',
      size: plainObject.certificateFile.size || plainObject.certificateFile.data.length || 0,
    };
  }

  return plainObject;
};

const getFacultyStudentIds = async (facultyId) => {
  const students = await User.find({ role: 'student', assignedFacultyId: facultyId }).select('_id');
  return students.map((student) => student._id);
};

const validateFacultyAccess = async (submission, facultyId) => {
  const student = await User.findById(submission.studentId).select('assignedFacultyId');
  if (!student) {
    return false;
  }

  return student.assignedFacultyId?.toString() === facultyId.toString();
};

const getPendingSubmissions = async (req, res, next) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const status = req.query.status || 'Pending';
    const search = req.query.search || '';

    const facultyStudentIds = await getFacultyStudentIds(req.user.id);
    const query = { status, studentId: { $in: facultyStudentIds } };

    if (search) {
      const matchedStudents = await User.find({
        role: 'student',
        $or: [
          { name: { $regex: search, $options: 'i' } },
          { regNo: { $regex: search, $options: 'i' } },
          { registerNumber: { $regex: search, $options: 'i' } }
        ],
        assignedFacultyId: req.user.id,
      }).select('_id');

      query.studentId = { $in: matchedStudents.map((student) => student._id) };
    }

    const submissions = await Submission.find(query)
      .populate('studentId', 'name regNo registerNumber department semesterBatch section semesterPercentage attendancePercentage libraryUsage')
      .populate('activityId', 'activityName maximumPoints')
      .sort({ submittedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const sanitizedSubmissions = submissions.map((submission) => sanitizeSubmission(submission));
    const total = await Submission.countDocuments(query);

    return sendSuccess(res, 200, 'Pending submissions fetched successfully', { submissions: sanitizedSubmissions, total, page, limit });
  } catch (error) {
    next(error);
  }
};

const exportSubmissions = async (req, res, next) => {
  try {
    const status = req.query.status || 'Pending';
    const facultyStudentIds = await getFacultyStudentIds(req.user.id);

    const submissions = await Submission.find({ status, studentId: { $in: facultyStudentIds } })
      .populate('studentId', 'name regNo registerNumber department section semesterPercentage attendancePercentage libraryUsage')
      .populate('activityId', 'activityName maximumPoints')
      .sort({ submittedAt: -1 });

    const rows = submissions.map((sub) => ({
      Student: sub.studentId?.name || '',
      'Register Number': sub.studentId?.registerNumber || sub.studentId?.regNo || '',
      Activity: sub.activityId?.activityName || '',
      'Activity Type': sub.activityType || sub.visitType || '',
      Level: sub.selectedLevel || '',
      'Duration (weeks)': sub.durationWeeks || '',
      'Project URL': sub.projectUrl || sub.proofUrl || '',
      Status: sub.status || '',
      'Points Awarded': sub.pointsAwarded ?? 0,
      'Suggested Points': sub.suggestedPoints ?? 0,
      'Submitted At': sub.submittedAt ? new Date(sub.submittedAt).toLocaleString() : '',
      Remarks: sub.teacherRemarks || '',
    }));

    const { exportRowsAsXlsx } = require('../utils/exporter');
    return exportRowsAsXlsx(res, rows, 'Submissions', `submissions-${status.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.xlsx`);
  } catch (error) {
    next(error);
  }
};

const getSubmissionDetails = async (req, res, next) => {
  try {
    const submission = await Submission.findById(req.params.id)
      .populate('studentId', 'name regNo registerNumber department semesterBatch section semesterPercentage attendancePercentage libraryUsage')
      .populate('activityId', 'activityName maximumPoints');

    if (!submission) return sendError(res, 404, 'Submission not found');

    const allowed = await validateFacultyAccess(submission, req.user.id);
    if (!allowed) {
      return sendError(res, 403, 'Only the recommended faculty can review this submission');
    }

    return sendSuccess(res, 200, 'Submission details fetched successfully', sanitizeSubmission(submission));
  } catch (error) {
    next(error);
  }
};

const approveSubmission = async (req, res, next) => {
  try {
    const { pointsAwarded, teacherRemarks } = req.body;
    const submission = await Submission.findById(req.params.id);
    if (!submission) return sendError(res, 404, 'Submission not found');

    const allowed = await validateFacultyAccess(submission, req.user.id);
    if (!allowed) {
      return sendError(res, 403, 'Only the recommended faculty can review this submission');
    }

    const activity = await Activity.findById(submission.activityId);
    if (!activity) return sendError(res, 404, 'Activity not found');

    const calculated = calculateSubmissionScore(activity, submission);
    const safePoints = Number(pointsAwarded ?? calculated.suggestedPoints ?? calculated.pointsAwarded ?? 0);

    if (safePoints > activity.maximumPoints) {
      return sendError(res, 400, 'Points awarded cannot exceed maximum points for the activity');
    }

    submission.status = 'FacultyApproved';
    submission.suggestedPoints = calculated.suggestedPoints;
    submission.pointsAwarded = safePoints;
    submission.teacherRemarks = teacherRemarks || calculated.scoreSummary;
    submission.verifiedBy = req.user.id;
    submission.verifiedAt = new Date();
    await submission.save();
    await syncStudentPoints(submission.studentId);

    await logAudit(req, {
      action: 'Submission approved by faculty',
      entityType: 'Submission',
      entityId: submission._id,
      details: { activity: activity.activityName, pointsAwarded: safePoints },
    });
    await notifySubmissionStatus({ submission, action: 'faculty-approved', actorName: req.user.name });

    return sendSuccess(res, 200, 'Submission approved — pending HOD verification', sanitizeSubmission(submission));
  } catch (error) {
    next(error);
  }
};

const rejectSubmission = async (req, res, next) => {
  try {
    const { teacherRemarks } = req.body;
    const submission = await Submission.findById(req.params.id);
    if (!submission) return sendError(res, 404, 'Submission not found');

    const allowed = await validateFacultyAccess(submission, req.user.id);
    if (!allowed) {
      return sendError(res, 403, 'Only the recommended faculty can review this submission');
    }

    submission.status = 'Rejected';
    submission.teacherRemarks = teacherRemarks || 'Please resubmit with clearer evidence.';
    submission.verifiedBy = req.user.id;
    submission.verifiedAt = new Date();
    submission.pointsAwarded = 0;
    await submission.save();
    await syncStudentPoints(submission.studentId);

    await logAudit(req, {
      action: 'Submission rejected by faculty',
      entityType: 'Submission',
      entityId: submission._id,
      details: { teacherRemarks: submission.teacherRemarks },
    });
    await notifySubmissionStatus({ submission, action: 'rejected', actorName: req.user.name });

    return sendSuccess(res, 200, 'Submission rejected successfully', sanitizeSubmission(submission));
  } catch (error) {
    next(error);
  }
};

const bulkApproveSubmissions = async (req, res, next) => {
  try {
    const { ids = [], pointsAwarded, teacherRemarks } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) return sendError(res, 400, 'No submissions selected');

    const submissions = await Submission.find({ _id: { $in: ids } });
    if (submissions.length !== ids.length) return sendError(res, 404, 'Some selected submissions were not found');

    let approved = 0;
    const affectedStudentIds = new Set();
    for (const submission of submissions) {
      if (submission.status !== 'Pending') continue;
      const allowed = await validateFacultyAccess(submission, req.user.id);
      if (!allowed) continue;

      const activity = await Activity.findById(submission.activityId);
      const calculated = calculateSubmissionScore(activity, submission);
      const safePoints = Number(pointsAwarded ?? calculated.suggestedPoints ?? calculated.pointsAwarded ?? 0);
      if (activity && safePoints > activity.maximumPoints) continue;

      submission.status = 'FacultyApproved';
      submission.suggestedPoints = calculated.suggestedPoints;
      submission.pointsAwarded = safePoints;
      submission.teacherRemarks = teacherRemarks || calculated.scoreSummary;
      submission.verifiedBy = req.user.id;
      submission.verifiedAt = new Date();
      await submission.save();
      await notifySubmissionStatus({ submission, action: 'faculty-approved', actorName: req.user.name });
      affectedStudentIds.add(String(submission.studentId));
      approved += 1;
    }

    await Promise.all([...affectedStudentIds].map((id) => syncStudentPoints(id)));

    await logAudit(req, {
      action: 'Bulk approved submissions',
      entityType: 'Submission',
      entityId: ids,
      details: { approved },
    });

    return sendSuccess(res, 200, `${approved} submission${approved === 1 ? '' : 's'} approved — pending HOD verification`, { approved });
  } catch (error) {
    next(error);
  }
};

const bulkRejectSubmissions = async (req, res, next) => {
  try {
    const { ids = [], teacherRemarks } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) return sendError(res, 400, 'No submissions selected');

    const submissions = await Submission.find({ _id: { $in: ids } });
    if (submissions.length !== ids.length) return sendError(res, 404, 'Some selected submissions were not found');

    let rejected = 0;
    const affectedStudentIds = new Set();
    for (const submission of submissions) {
      if (submission.status !== 'Pending') continue;
      const allowed = await validateFacultyAccess(submission, req.user.id);
      if (!allowed) continue;

      submission.status = 'Rejected';
      submission.teacherRemarks = teacherRemarks || 'Please resubmit with clearer evidence.';
      submission.verifiedBy = req.user.id;
      submission.verifiedAt = new Date();
      submission.pointsAwarded = 0;
      await submission.save();
      await notifySubmissionStatus({ submission, action: 'rejected', actorName: req.user.name });
      affectedStudentIds.add(String(submission.studentId));
      rejected += 1;
    }

    await Promise.all([...affectedStudentIds].map((id) => syncStudentPoints(id)));

    await logAudit(req, {
      action: 'Bulk rejected submissions',
      entityType: 'Submission',
      entityId: ids,
      details: { rejected },
    });

    return sendSuccess(res, 200, `${rejected} submission${rejected === 1 ? '' : 's'} rejected`, { rejected });
  } catch (error) {
    next(error);
  }
};

const getDashboardStats = async (req, res, next) => {
  try {
    const facultyStudentIds = await getFacultyStudentIds(req.user.id);

    const [pending, approved, rejected, totalStudents, totalPoints] = await Promise.all([
      Submission.countDocuments({ status: 'Pending', studentId: { $in: facultyStudentIds } }),
      Submission.countDocuments({ status: 'Approved', studentId: { $in: facultyStudentIds } }),
      Submission.countDocuments({ status: 'Rejected', studentId: { $in: facultyStudentIds } }),
      User.countDocuments({ role: 'student', assignedFacultyId: req.user.id }),
      Submission.aggregate([
        { $match: { status: 'Approved', studentId: { $in: facultyStudentIds } } },
        { $group: { _id: null, total: { $sum: '$pointsAwarded' } } }
      ])
    ]);

    return sendSuccess(res, 200, 'Dashboard stats fetched successfully', {
      pending,
      approved,
      rejected,
      totalStudents,
      totalPointsAwarded: totalPoints[0]?.total || 0
    });
  } catch (error) {
    next(error);
  }
};

const runAiReview = async (req, res, next) => {
  try {
    const submission = await Submission.findById(req.params.id);
    if (!submission) return sendError(res, 404, 'Submission not found');

    const allowed = await validateFacultyAccess(submission, req.user.id);
    if (!allowed) {
      return sendError(res, 403, 'Only the recommended faculty can review this submission');
    }

    const review = await reviewSubmission(submission._id);
    const provider = getProvider();
    return sendSuccess(res, 200, `AI review completed (${provider || 'rule engine'})`, {
      ...review,
      submissionId: submission._id,
    });
  } catch (error) {
    next(error);
  }
};

const applyAiReview = async (req, res, next) => {
  try {
    const submission = await Submission.findById(req.params.id);
    if (!submission) return sendError(res, 404, 'Submission not found');

    const allowed = await validateFacultyAccess(submission, req.user.id);
    if (!allowed) {
      return sendError(res, 403, 'Only the recommended faculty can review this submission');
    }

    if (!submission.aiReview) return sendError(res, 400, 'No AI review is available for this submission');

    const activity = await Activity.findById(submission.activityId);
    const maxPoints = Number(activity?.maximumPoints || 0);
    const suggestedPoints = Math.min(Number(submission.aiReview.suggestedPoints || 0), maxPoints);

    submission.suggestedPoints = suggestedPoints;
    submission.teacherRemarks = submission.aiReview.reasoning || submission.teacherRemarks;
    await submission.save();

    return sendSuccess(res, 200, 'AI suggestion applied — review and confirm', sanitizeSubmission(submission));
  } catch (error) {
    next(error);
  }
};

const getAcademicMetricsRegNos = async (req, res, next) => {
  try {
    const students = await User.find({ role: 'student' })
      .select('registerNo registerNumber regNo')
      .lean();
    const regNos = students.map((s) => s.registerNo || s.registerNumber || s.regNo).filter(Boolean);
    return sendSuccess(res, 200, 'Register numbers fetched', regNos);
  } catch (error) {
    next(error);
  }
};

const downloadAcademicMetricsTemplate = async (req, res, next) => {
  try {
    const headers = ['Student Name', 'Reg No', 'Semester Percentage', 'Attendance Percentage', 'Library Usage'];
    const example = ['John Doe', '2021BCA001', '85.5', '92.0', '15'];
    const worksheet = XLSX.utils.aoa_to_sheet([headers, example]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Academic Metrics');
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="academic-metrics-template.xlsx"');
    return res.send(buffer);
  } catch (error) {
    next(error);
  }
};

const bulkUploadAcademicMetrics = async (req, res, next) => {
  try {
    const { rows = [] } = req.body;
    if (!Array.isArray(rows) || rows.length === 0) {
      return sendError(res, 400, 'No data rows provided');
    }

    const students = await User.find({ role: 'student' })
      .select('_id name registerNo registerNumber regNo semesterPercentage attendancePercentage libraryUsage')
      .lean();

    const studentMap = new Map();
    for (const student of students) {
      const key = (student.registerNo || student.registerNumber || student.regNo || '').trim();
      if (key) studentMap.set(key, student);
    }

    const summary = {
      totalRows: rows.length,
      successCount: 0,
      failureCount: 0,
      skippedCount: 0,
      results: []
    };

    for (const [index, row] of rows.entries()) {
      const rowIndex = index + 1;
      const { studentName, regNo, semesterPercentage, attendancePercentage, libraryUsage } = row;
      const regNoKey = String(regNo || '').trim();

      const errors = [];

      if (!regNoKey) {
        errors.push('Reg No is required');
      } else if (!studentMap.has(regNoKey)) {
        errors.push(`Reg No "${regNoKey}" not found in your assigned students`);
      }

      if (semesterPercentage === undefined || semesterPercentage === null || semesterPercentage === '') {
        errors.push('Semester Percentage is required');
      } else if (isNaN(Number(semesterPercentage)) || Number(semesterPercentage) < 0 || Number(semesterPercentage) > 100) {
        errors.push('Semester Percentage must be a number between 0 and 100');
      }

      if (attendancePercentage === undefined || attendancePercentage === null || attendancePercentage === '') {
        errors.push('Attendance Percentage is required');
      } else if (isNaN(Number(attendancePercentage)) || Number(attendancePercentage) < 0 || Number(attendancePercentage) > 100) {
        errors.push('Attendance Percentage must be a number between 0 and 100');
      }

      let libraryNum = 0;
      if (libraryUsage !== undefined && libraryUsage !== null && libraryUsage !== '') {
        libraryNum = Number(libraryUsage);
        if (isNaN(libraryNum) || libraryNum < 0) {
          libraryNum = 0;
        }
      }

      if (errors.length > 0) {
        summary.failureCount += 1;
        summary.results.push({
          rowIndex,
          success: false,
          regNo: regNoKey,
          studentName: studentName || '',
          errors
        });
        continue;
      }

      const student = studentMap.get(regNoKey);
      if (!student) {
        summary.failureCount += 1;
        summary.results.push({
          rowIndex,
          success: false,
          regNo: regNoKey,
          studentName: studentName || '',
          errors: ['Student not found']
        });
        continue;
      }

      try {
        await User.findByIdAndUpdate(student._id, {
          $set: {
            semesterPercentage: Number(semesterPercentage),
            attendancePercentage: Number(attendancePercentage),
            libraryUsage: libraryNum
          }
        });

        summary.successCount += 1;
        summary.results.push({
          rowIndex,
          success: true,
          regNo: regNoKey,
          studentName: student.name || studentName
        });
      } catch (error) {
        summary.failureCount += 1;
        summary.results.push({
          rowIndex,
          success: false,
          regNo: regNoKey,
          studentName: student.name || studentName,
          errors: [error.message || 'Failed to update student']
        });
      }
    }

    await logAudit(req, {
      action: 'Bulk academic metrics upload',
      entityType: 'User',
      details: {
        totalRows: summary.totalRows,
        successCount: summary.successCount,
        failureCount: summary.failureCount,
        skippedCount: summary.skippedCount
      }
    });

    return sendSuccess(res, 200, 'Bulk academic metrics upload completed', summary);
  } catch (error) {
    next(error);
  }
};

const getScoreboard = async (req, res, next) => {
  try {
    const facultyStudentIds = await getFacultyStudentIds(req.user.id);

    const students = await User.find({ role: 'student', _id: { $in: facultyStudentIds } })
      .select('_id name registerNumber')
      .lean();

    if (!students.length) {
      return sendSuccess(res, 200, 'Scoreboard fetched successfully', { students: [], topStudents: [] });
    }

    const studentIds = students.map((s) => s._id);

    const submissions = await Submission.find({
      studentId: { $in: studentIds },
      status: 'Approved'
    })
      .populate('activityId', 'activityName vertical')
      .select('studentId activityId pointsAwarded submittedAt')
      .lean();

    const submissionsByStudent = submissions.reduce((acc, sub) => {
      const studentId = sub.studentId.toString();
      if (!acc[studentId]) acc[studentId] = [];
      acc[studentId].push({
        _id: sub._id,
        activityName: sub.activityId?.activityName || 'Activity',
        vertical: sub.activityId?.vertical || '',
        pointsAwarded: sub.pointsAwarded || 0,
        submittedAt: sub.submittedAt,
        status: 'Approved'
      });
      return acc;
    }, {});

    const studentsWithPoints = students.map((student) => {
      const studentSubmissions = submissionsByStudent[student._id.toString()] || [];
      const totalPoints = studentSubmissions.reduce((sum, s) => sum + (s.pointsAwarded || 0), 0);
      return {
        _id: student._id,
        name: student.name,
        registerNumber: student.registerNumber,
        totalPoints,
        submissions: studentSubmissions
      };
    });

    studentsWithPoints.sort((a, b) => b.totalPoints - a.totalPoints);

    const rankedStudents = studentsWithPoints.map((student, index) => ({
      ...student,
      rank: index + 1
    }));

    const topStudents = rankedStudents.slice(0, 5);

    return sendSuccess(res, 200, 'Scoreboard fetched successfully', {
      students: rankedStudents,
      topStudents
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { getPendingSubmissions, exportSubmissions, getSubmissionDetails, approveSubmission, rejectSubmission, bulkApproveSubmissions, bulkRejectSubmissions, getDashboardStats, runAiReview, applyAiReview, getAcademicMetricsRegNos, downloadAcademicMetricsTemplate, bulkUploadAcademicMetrics, getScoreboard };
