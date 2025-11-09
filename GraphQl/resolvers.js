const Student = require("../models/Student");
const Course = require("../models/Course");
const User = require("../models/user");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const { generateToken, guardResolver } = require("../utils/auth");

const resolvers = {
  Student: {
    courses: async (parent) => {
      if (
        parent.courses &&
        parent.courses.length > 0 &&
        parent.courses[0].title
      ) {
        return parent.courses;
      }
      const student = await Student.findById(parent._id).populate("courses");
      return student.courses || [];
    },

    coursesCount: async (parent) => {
      if (
        parent.courses &&
        parent.courses.length > 0 &&
        parent.courses[0].title
      ) {
        return parent.courses.length;
      }

      const student = await Student.findById(parent._id);
      return student.courses?.length || 0;
    },
  },

  Course: {
    students: async (parent) => {
      if (
        parent.students &&
        parent.students.length > 0 &&
        parent.students[0].name
      ) {
        return parent.students;
      }
      const course = await Course.findById(parent._id).populate("students");
      return course.students || [];
    },

    studentsCount: async (parent) => {
      if (
        parent.students &&
        parent.students.length > 0 &&
        parent.students[0].name
      ) {
        return parent.students.length;
      }
      const course = await Course.findById(parent._id);
      return course.students?.length || 0;
    },
  },

  Query: {
    getAllStudents: guardResolver(async (_, { filter, options }) => {
      let query = {};

      if (filter) {
        if (filter.major) {
          query.major = new RegExp("^" + filter.major + "$", "i");
        }
        if (filter.nameContains) {
          query.name = new RegExp(filter.nameContains, "i");
        }
        if (filter.emailContains) {
          query.email = new RegExp(filter.emailContains, "i");
        }
        if (filter.minAge !== undefined || filter.maxAge !== undefined) {
          query.age = {};
          if (filter.minAge !== undefined) query.age.$gte = filter.minAge;
          if (filter.maxAge !== undefined) query.age.$lte = filter.maxAge;
        }
      }

      let studentsQuery = Student.find(query);

      if (options?.sortBy) {
        const sortOrder = options.sortOrder === "DESC" ? -1 : 1;
        studentsQuery = studentsQuery.sort({ [options.sortBy]: sortOrder });
      }

      const limit = Math.min(options?.limit || 10, 50);
      const offset = options?.offset || 0;

      studentsQuery = studentsQuery.skip(offset).limit(limit);

      return await studentsQuery.populate("courses");
    }),

    getStudent: guardResolver(
      async (_, { id }) => await Student.findById(id).populate("courses")
    ),

    getAllCourses: guardResolver(async (_, { filter, options }) => {
      let query = {};

      if (filter) {
        if (filter.codePrefix) {
          query.code = new RegExp("^" + filter.codePrefix, "i");
        }
        if (filter.titleContains) {
          query.title = new RegExp(filter.titleContains, "i");
        }
        if (filter.instructor) {
          query.instructor = new RegExp("^" + filter.instructor + "$", "i");
        }
        if (
          filter.minCredits !== undefined ||
          filter.maxCredits !== undefined
        ) {
          query.credits = {};
          if (filter.minCredits !== undefined)
            query.credits.$gte = filter.minCredits;
          if (filter.maxCredits !== undefined)
            query.credits.$lte = filter.maxCredits;
        }
      }

      let coursesQuery = Course.find(query);

      if (options?.sortBy) {
        const sortOrder = options.sortOrder === "DESC" ? -1 : 1;
        coursesQuery = coursesQuery.sort({ [options.sortBy]: sortOrder });
      }

      const limit = Math.min(options?.limit || 10, 50);
      const offset = options?.offset || 0;

      coursesQuery = coursesQuery.skip(offset).limit(limit);

      return await coursesQuery.populate("students");
    }),

    getCourse: guardResolver(
      async (_, { id }) => await Course.findById(id).populate("students")
    ),

    searchStudentsByMajor: guardResolver(
      async (_, { major }) =>
        await Student.find({
          major: new RegExp("^" + major + "$", "i"),
        }).populate("courses")
    ),
  },

  Mutation: {
    addStudent: guardResolver(async (_, { name, email, age, major }) => {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email)) {
        throw new Error("Invalid email format");
      }

      if (age < 16) {
        throw new Error("Age must be at least 16");
      }

      const existingStudent = await Student.findOne({
        email: email.toLowerCase(),
      });
      if (existingStudent) {
        throw new Error("Email already in use");
      }

      const student = await Student.create({
        name,
        email: email.toLowerCase(),
        age,
        major,
      });
      return await student.populate("courses");
    }),

    updateStudent: guardResolver(async (_, { id, input }) => {
      if (input.email) {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(input.email)) {
          throw new Error("Invalid email format");
        }

        const existingStudent = await Student.findOne({
          email: input.email.toLowerCase(),
          _id: { $ne: id },
        });
        if (existingStudent) {
          throw new Error("Email already in use");
        }

        input.email = input.email.toLowerCase();
      }

      if (input.age !== undefined && input.age < 16) {
        throw new Error("Age must be at least 16");
      }

      const student = await Student.findByIdAndUpdate(id, input, {
        new: true,
        runValidators: true,
      }).populate("courses");

      if (!student) {
        throw new Error("Student not found");
      }

      return student;
    }),

    deleteStudent: guardResolver(async (_, { id }) => {
      const student = await Student.findByIdAndDelete(id);
      if (!student) return false;
      await Course.updateMany(
        { students: student._id },
        { $pull: { students: student._id } }
      );
      return true;
    }),

    addCourse: guardResolver(
      async (_, { title, code, credits, instructor }) => {
        if (credits < 1 || credits > 6) {
          throw new Error("Credits must be between 1 and 6");
        }

        const existingCourse = await Course.findOne({
          code: code.toUpperCase(),
        });
        if (existingCourse) {
          throw new Error("Course code already exists");
        }

        const course = await Course.create({
          title,
          code: code.toUpperCase(),
          credits,
          instructor,
        });
        return await course.populate("students");
      }
    ),

    updateCourse: guardResolver(async (_, { id, input }) => {
      if (input.credits !== undefined) {
        if (input.credits < 1 || input.credits > 6) {
          throw new Error("Credits must be between 1 and 6");
        }
      }

      if (input.code) {
        const existingCourse = await Course.findOne({
          code: input.code.toUpperCase(),
          _id: { $ne: id },
        });
        if (existingCourse) {
          throw new Error("Course code already exists");
        }

        input.code = input.code.toUpperCase();
      }

      const course = await Course.findByIdAndUpdate(id, input, {
        new: true,
        runValidators: true,
      }).populate("students");

      if (!course) {
        throw new Error("Course not found");
      }

      return course;
    }),

    deleteCourse: guardResolver(async (_, { id }) => {
      const course = await Course.findByIdAndDelete(id);

      if (!course) return false;
      await Student.updateMany(
        { courses: course._id },
        { $pull: { courses: course._id } }
      );
      return true;
    }),

    signup: async (_, { email, password }) => {
      email = email.toLowerCase();
      const hashedPassword = await bcrypt.hash(password, 10);
      const user = await User.create({ email, password: hashedPassword });
      const token = generateToken(user);
      return { user, token };
    },

    login: async (_, { email, password }) => {
      email = email.toLowerCase();
      const user = await User.findOne({ email });
      if (!user) throw new Error("Invalid credentials");
      const isMatched = await bcrypt.compare(password, user.password);
      if (!isMatched) throw new Error("Invalid credentials");
      const token = generateToken(user);
      return { user, token };
    },

    enrollStudent: guardResolver(async (_, { studentId, courseId }) => {
      const student = await Student.findById(studentId);
      if (!student) {
        throw new Error("Student not found");
      }

      const course = await Course.findById(courseId);
      if (!course) {
        throw new Error("Course not found");
      }

      const alreadyEnrolled = student.courses.some(
        (id) => id.toString() === courseId
      );

      if (alreadyEnrolled) {
        return await student.populate("courses");
      }

      student.courses.push(courseId);
      await student.save();

      course.students.push(studentId);
      await course.save();

      return await student.populate("courses");
    }),

    unenrollStudent: guardResolver(async (_, { studentId, courseId }) => {
      const student = await Student.findById(studentId);
      if (!student) {
        throw new Error("Student not found");
      }

      const course = await Course.findById(courseId);
      if (!course) {
        throw new Error("Course not found");
      }

      student.courses = student.courses.filter(
        (id) => id.toString() !== courseId
      );
      await student.save();

      course.students = course.students.filter(
        (id) => id.toString() !== studentId
      );
      await course.save();

      return await student.populate("courses");
    }),
  },
};

module.exports = resolvers;
